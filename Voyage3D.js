// Voyage3D.js : affiche le vrai vaisseau 3D du « Journal de bord » avec Three.js.
// Modèle : « Striker », pack Ultimate Spaceships de Quaternius, licence CC0 (domaine public).
// Voyage.js calcule où doit être le vaisseau ; ce module ne fait que le dessiner.
// S'il échoue (pas de WebGL, CDN bloqué…), le vaisseau SVG reste affiché.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const voyage = document.querySelector('.voyage');
const sticky = voyage?.querySelector('.voyage-sticky');

if (sticky && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    init().catch((err) => console.warn('Vaisseau 3D indisponible, on garde le SVG :', err));
}

async function init() {
    const canvas = document.createElement('canvas');
    canvas.className = 'voyage-3d';
    canvas.setAttribute('aria-hidden', 'true');

    const lowPower = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !lowPower, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, lowPower ? 1 : 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const FOV = 35, DIST = 40;
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
    camera.position.set(0, 0, DIST);

    // Éclairage « espace » : lumière principale blanche + contre-jours violet et cyan aux couleurs du site
    scene.add(new THREE.HemisphereLight(0xdcd6ff, 0x1b1530, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(5, 10, 12);
    scene.add(key);
    const rimViolet = new THREE.DirectionalLight(0x7c3aed, 3);
    rimViolet.position.set(-10, 4, -8);
    scene.add(rimViolet);
    const rimCyan = new THREE.DirectionalLight(0x06b6d4, 2);
    rimCyan.position.set(8, -6, -6);
    scene.add(rimCyan);

    // Hiérarchie : position -> tangage (direction du vol) -> roulis (virage) -> modèle
    const holder = new THREE.Group();
    const pitch = new THREE.Group();
    const roll = new THREE.Group();
    holder.add(pitch); pitch.add(roll); scene.add(holder);

    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync('assets/models/vaisseau.glb');
    const model = gltf.scene;

    // centrer le modèle et le tourner pour que le nez (+Z) pointe vers la droite de l'écran (+X)
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(center);
    const pivot = new THREE.Group();
    pivot.add(model);
    pivot.rotation.y = Math.PI / 2;
    roll.add(pivot);
    const shipLength = box.getSize(new THREE.Vector3()).z;

    // Lueur des réacteurs : sprites additifs à l'arrière, ils grandissent avec la vitesse
    const glowTex = makeGlowTexture();
    const flames = [-1.6, 1.6].map((z) => {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({
            map: glowTex, color: 0x67e8f9, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
        }));
        s.position.set(-shipLength / 2 - 0.4, 0, z);
        roll.add(s);
        return s;
    });

    // Tirs laser : petits traits roses qui partent vers l'avant
    const laserGeo = new THREE.CylinderGeometry(0.08, 0.08, 4, 6).rotateZ(Math.PI / 2);
    const laserMat = new THREE.MeshBasicMaterial({ color: 0xff4fa3, blending: THREE.AdditiveBlending, transparent: true });
    const lasers = [];

    // état visé (envoyé par Voyage.js) et état affiché (lissé)
    const target = { cruise: 0, thrust: 1, depart: 0, approach: 1 };
    // g = progression sur la route complète : -1 (haut de la page) -> 0 (début de l'orbite) -> 1 (fin de l'orbite)
    const shown = { ...target, g: -1, bank: 0 };

    // Mouvement permanent : l'orbite tourne toute seule (≈ un tour toutes les 14 s), le défilement s'y ajoute.
    // Elle tourne dans le DERNIER SENS DE DÉFILEMENT : si tu remontes, elle continue à l'envers
    // (sinon, à l'arrêt, le vaisseau refaisait demi-tour tout seul pour repartir vers le bas).
    const SPIN_SPEED = (Math.PI * 2) / 14;
    let spin = 0;          // décalage d'orbite, toujours ramené entre -π et π
    let scrollDir = 1;     // dernier sens de défilement (+1 descend, -1 remonte)
    let spinDir = 1;       // sens de la rotation automatique, suit scrollDir en douceur
    let lastProgress = null;

    // Pilote automatique : si on arrête de défiler pendant l'approche, la spirale d'arrivée ou le départ,
    // le vaisseau ne se fige plus : il continue sa course dans le dernier sens de défilement
    // (vers l'orbite en descendant, vers la sortie en remontant), jusqu'à une étape où il tourne tout seul.
    const ARRIVE = 0.25;          // à partir d'ici, l'orbite tourne d'elle-même (rotation automatique)
    const AUTO_G = 0.45;          // vitesse du pilote sur la route (≈ 3 s pour l'approche complète)
    const AUTO_DEPART = 0.35;     // vitesse du pilote pendant le départ (≈ 3 s)
    const IDLE = 0.35;            // délai sans défilement avant que le pilote prenne la main (s)
    let autoG = null, autoDepart = 0, idleTime = 0;
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

    // Route complète. g < 0 : approche depuis le haut de la page (courbe de Bézier) ; g >= 0 : orbite.
    const START = { x: 1.3, y: -0.7, z: 0 };     // bien hors de l'écran, en haut à droite (invisible tout en haut de la page)
    const SWOOP = { x: 0.45, y: 0.35, z: 0.7 };  // passe au milieu, près de nous
    function route(g) {
        if (g >= 0) return window.voyagePath(g, spin);
        const end = window.voyagePath(0, spin);  // rejoint pile le début de l'orbite
        const u = 1 + g, v = 1 - u;
        const mix = (k) => v * v * START[k] + 2 * v * u * SWOOP[k] + u * u * end[k];
        return { x: mix('x'), y: mix('y'), z: mix('z') };
    }
    let viewW = 1, viewH = 1, scale = 1;
    const DEPTH = 10; // profondeur de l'orbite (z = ±1 -> ±10 unités)
    pitch.rotation.order = 'YZX'; // d'abord monter/descendre le nez, puis tourner (lacet)

    // position à l'écran (fractions) + profondeur -> coordonnées 3D, sans décaler la position à l'écran
    const toWorld = (fx, fy, fz, out) => {
        const zw = fz * DEPTH;
        const persp = (DIST - zw) / DIST;
        return out.set((fx - 0.5) * viewW * persp, (0.5 - fy) * viewH * persp, zw);
    };
    const cur = new THREE.Vector3(), nxt = new THREE.Vector3(), dir = new THREE.Vector3();
    let yaw = 0, climb = 0, prevYaw = 0, prevY = 0.5;
    let pathYaw = 0, pathClimb = 0, uTurn = 0;
    // sens de déplacement RÉEL (défilement + rotation automatique) : -1 = il recule, il fait alors demi-tour
    let travel = 1, prevG = -1, prevDepart = 0, front = null;
    let pendingDir = 1, pendingTime = 0;                 // un demi-tour doit être confirmé pendant un court instant
    const stats = { flips: 0, nan: 0, frames: 0 };       // pour la campagne de tests (tests/campagne.js)
    // différence d'angle par le plus court chemin (entre -π et π)
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

    function resize() {
        // le canvas couvre tout l'écran (et plus seulement le bloc collant) : le vaisseau peut en sortir
        const w = innerWidth, h = innerHeight;
        renderer.setSize(w, h); // taille CSS = taille de la fenêtre, au pixel près
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        // taille visible du plan z = 0 vu par la caméra
        viewH = 2 * DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        viewW = viewH * camera.aspect;
        // même taille à l'écran que l'ancien vaisseau SVG : entre 180 et 340 px de long
        const px = Math.min(340, Math.max(180, w * 0.3));
        scale = (px / h) * viewH / shipLength;
        holder.scale.setScalar(scale);
    }

    let visible = false, running = false, last = performance.now();
    function frame(now) {
        if (!visible || document.hidden) { running = false; return; }
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        // lissage indépendant du nombre d'images par seconde : plus le chiffre est petit, plus c'est « glissé »
        const k = 1 - Math.exp(-dt * 4.5);
        const kFast = 1 - Math.exp(-dt * 8);
        // objectif = position du défilement, mais le pilote peut avoir de l'avance dans le dernier sens de défilement
        const scrollG = target.cruise - target.approach;
        if (autoG === null) autoG = scrollG;
        autoG = scrollDir > 0 ? Math.max(autoG, scrollG) : Math.min(autoG, scrollG);
        autoDepart = scrollDir > 0 ? Math.max(autoDepart, target.depart) : Math.min(autoDepart, target.depart);
        idleTime += dt;
        if (idleTime > IDLE) {
            if (autoDepart > 0.001) {
                // départ entamé : il file jusqu'au bout (ou revient sur l'orbite en remontant)
                autoDepart = Math.min(1, Math.max(0, autoDepart + scrollDir * AUTO_DEPART * dt));
            } else if (autoG > -0.98 && autoG < ARRIVE) {
                // approche / spirale : il rejoint l'orbite (ou repart vers le haut en remontant)
                autoG = Math.min(ARRIVE, Math.max(-1, autoG + scrollDir * AUTO_G * dt));
            }
        }
        shown.g += (autoG - shown.g) * k;
        shown.depart += (autoDepart - shown.depart) * k;
        shown.thrust += (target.thrust - shown.thrust) * kFast;
        // rotation automatique : seulement sur l'orbite complète (pas pendant l'approche ni la spirale d'arrivée,
        // sinon le point visé se baladait d'un bout à l'autre de l'écran), et elle s'efface pendant le départ
        spinDir += (scrollDir - spinDir) * (1 - Math.exp(-dt * 2));
        const onOrbit = smooth(0.12, 0.25, shown.g) * (1 - smooth(0, 0.5, shown.depart));
        const autoSpin = SPIN_SPEED * spinDir * onOrbit * dt;
        spin += autoSpin;
        spin += wrap(-spin) * (1 - onOrbit) * (1 - Math.exp(-dt * 2)); // hors orbite : revient en douceur à 0
        spin = wrap(spin);

        // sens réel du mouvement : avance sur la route (défilement + rotation automatique) et avance du départ.
        // Le recalage vers 0 n'est PAS compté : ce n'est pas un vrai déplacement (sinon demi-tour parasite au départ).
        const motion = (shown.g - prevG) * Math.PI * 3 + autoSpin + (shown.depart - prevDepart) * 8;
        prevG = shown.g; prevDepart = shown.depart;
        const dirNow = motion / dt > 0.08 ? 1 : motion / dt < -0.08 ? -1 : 0;
        // demi-tour seulement si le nouveau sens dure au moins 0,15 s (évite les allers-retours nerveux)
        if (dirNow && dirNow !== travel) {
            pendingTime = dirNow === pendingDir ? pendingTime + dt : 0;
            pendingDir = dirNow;
            if (pendingTime > 0.15) { travel = dirNow; stats.flips++; pendingTime = 0; }
        } else pendingTime = 0;

        // On lisse la PROGRESSION, puis on recalcule le point sur la route :
        // le vaisseau glisse toujours le long de la courbe, même si la molette avance par à-coups.
        const here = route(shown.g);
        shown.x = here.x; shown.y = here.y; shown.z = here.z;
        // tangente : deux points très proches sur la route (décalés au bout pour ne jamais être identiques)
        const a = Math.min(shown.g, 0.998);
        const tail = route(a), nose = route(a + 0.002);
        const t = now / 1000;

        // Départ : il revient au centre, vire vers nous et fonce vers la caméra jusqu'à la dépasser.
        // Tout dépend de « depart » (0 -> 1) : en remontant, il refait le chemin à l'envers.
        const e = shown.depart;
        const turn = e * e * (3 - 2 * e);                // départ et arrivée en douceur
        const rush = Math.pow(e, 2.2) * (DIST + 6) / DEPTH; // accélère vers la fin, puis passe derrière la caméra
        const sx = shown.x + (0.5 - shown.x) * turn;
        const sy = shown.y + (0.55 - shown.y) * turn;

        const zNow = shown.z * (1 - turn) + rush;
        toWorld(sx, sy, zNow, cur);
        // devant ou derrière le bloc des cartes, d'après sa vraie position (avec la rotation automatique)
        const isFront = zNow > 0 || shown.g < -0.02;
        if (isFront !== front) { front = isFront; voyage.classList.toggle('is-front', isFront); }
        holder.position.copy(cur);
        // léger flottement vertical au repos (pas de glissement de côté : le nez resterait de travers)
        const idle = 1 - turn;
        holder.position.y += Math.sin(t * 1.4) * 0.25 * idle;

        // orientation : le nez suit la direction du trajet (point actuel -> point suivant)
        toWorld(nose.x, nose.y, nose.z, nxt);
        toWorld(tail.x, tail.y, tail.z, dir);
        dir.subVectors(nxt, dir);
        if (dir.lengthSq() > 1e-6) {
            pathYaw = Math.atan2(-dir.z, dir.x);
            pathClimb = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
        }
        // Au départ, il se met bien de face AVANT de grossir (dès 60 % du départ) :
        // nez pile vers nous (-90°), légèrement piqué vers le bas pour qu'on voie le cockpit, ailes à plat.
        const f = Math.min(1, e / 0.6);
        const face = f * f * (3 - 2 * f);

        // NEZ DEVANT, QUEUE QUI SUIT : le cap = la tangente exacte de la courbe, à chaque image (aucun retard).
        // Seul le demi-tour (quand on remonte) est lissé : un décalage qui passe en douceur de 0 à 180°.
        uTurn += ((travel > 0 ? 0 : Math.PI) - uTurn) * (1 - Math.exp(-dt * 3));
        const goYaw = pathYaw + uTurn;
        const goClimb = pathClimb * Math.cos(uTurn);       // retourné, il monte quand la courbe descend
        // départ : nez vers nous en descendant, vers le fond (réacteurs visibles) en remontant
        const faceYaw = -Math.PI / 2 + uTurn;
        yaw = goYaw + wrap(faceYaw - goYaw) * face;
        climb = goClimb + (-0.18 * Math.cos(uTurn) - goClimb) * face;
        // roulis de virage : il penche vers l'intérieur du virage, comme un avion (selon la vitesse de rotation)
        const yawRate = wrap(yaw - prevYaw) / Math.max(dt, 0.001);
        prevYaw = yaw;
        const vy = (shown.y - prevY) / Math.max(dt, 0.001);
        prevY = shown.y;
        const bankTarget = THREE.MathUtils.clamp(-yawRate * 0.35 + vy * 2.5, -1.1, 1.1);
        shown.bank += (bankTarget - shown.bank) * (1 - Math.exp(-dt * 3));

        // petit tangage/lacet vivant au repos
        const wobbleYaw = Math.sin(t * 0.9) * 0.06 * idle;
        const wobbleClimb = Math.sin(t * 1.3 + 1) * 0.05 * idle;
        pitch.rotation.set(0, yaw + wobbleYaw, climb + wobbleClimb);
        // roulis : virage + léger balancement ; on garde le cockpit tourné vers nous quand il va à gauche ou à droite
        // pendant le départ, le roulis s'efface : il arrive droit, pas couché sur le côté
        roll.rotation.x = (shown.bank + Math.sin(t * 1.1) * 0.08 + 0.35 * Math.cos(yaw)) * (1 - face);

        const flicker = 1 + Math.sin(t * 40) * 0.08;
        const boost = shown.thrust + turn * 2.5;          // plein gaz pour partir
        flames.forEach((f) => f.scale.set(3 * boost * flicker, 1.6 * (1 + turn) * flicker, 1));

        for (let i = lasers.length - 1; i >= 0; i--) {
            const l = lasers[i];
            l.userData.life -= dt;
            l.translateX(dt * 90);
            l.material.opacity = Math.max(0, l.userData.life / 0.6);
            if (l.userData.life <= 0) { scene.remove(l); l.material.dispose(); lasers.splice(i, 1); }
        }

        if (![holder.position.x, holder.position.y, holder.position.z, yaw, climb].every(Number.isFinite)) stats.nan++;
        stats.frames++;
        renderer.render(scene, camera);
        requestAnimationFrame(frame);
    }
    function start() {
        if (running || !visible || document.hidden) return;
        running = true;
        last = performance.now();
        requestAnimationFrame(frame);
    }

    // on ne dessine que quand la section est à l'écran
    // (avec une marge : le vaisseau peut déborder au-dessus ou en dessous de la section)
    new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        canvas.classList.toggle('is-off', !visible); // section loin de l'écran : on cache la dernière image
        start();
    }, { rootMargin: '30% 0px 150% 0px' }).observe(voyage); // 150 % en bas : il arrive depuis le haut de la page
    document.addEventListener('visibilitychange', start);
    addEventListener('resize', resize);
    resize();

    // hors du bloc collant (qui coupe tout ce qui dépasse), mais toujours dans la section
    voyage.prepend(canvas);
    voyage.classList.add('has-3d');

    window.voyage3D = {
        update(state) {
            // dernier sens de défilement (on le garde quand on s'arrête)
            const progress = state.cruise - state.approach + state.depart;
            if (lastProgress !== null && Math.abs(progress - lastProgress) > 1e-4) {
                scrollDir = progress > lastProgress ? 1 : -1;
                idleTime = 0; // on défile : le pilote automatique rend la main
            }
            lastProgress = progress;
            Object.assign(target, state);
            start();
        },
        // état interne, lu par la campagne de tests
        debug() {
            const p = holder.position;
            return { g: shown.g, depart: shown.depart, autoG, autoDepart, idleTime, spin, spinDir, scrollDir, travel, uTurn, yaw, climb,
                front, visible, x: p.x, y: p.y, z: p.z, ...stats };
        },
        fire() {
            holder.updateMatrixWorld();
            [-1.4, 1.4].forEach((z) => {
                const l = new THREE.Mesh(laserGeo, laserMat.clone());
                l.userData.life = 0.6;
                // départ au bout des canons, même direction que le vaisseau
                const start = new THREE.Vector3(shipLength / 2, 0, z).applyMatrix4(roll.matrixWorld);
                l.position.copy(start);
                l.quaternion.copy(pitch.getWorldQuaternion(new THREE.Quaternion()));
                l.scale.setScalar(scale * 3);
                scene.add(l);
                lasers.push(l);
            });
        },
    };
    dispatchEvent(new Event('voyage3d-ready'));
}

function makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(160,240,255,0.8)');
    grad.addColorStop(0.7, 'rgba(124,58,237,0.3)');
    grad.addColorStop(1, 'rgba(124,58,237,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
