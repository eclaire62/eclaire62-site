// Voyage.js : le vaisseau du « Journal de bord » traverse l'écran au fil du défilement.
// Sans ce fichier (ou avec « réduire les animations »), les étapes s'affichent en simple liste.
(() => {
    const voyage = document.querySelector('.voyage');
    if (!voyage || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ship = voyage.querySelector('.voyage-ship');
    const laser = voyage.querySelector('.ship-laser');
    const logs = [...voyage.querySelectorAll('.voyage-log')];
    const steps = logs.length;

    voyage.style.setProperty('--steps', steps);
    voyage.classList.add('is-live');

    const logsBox = voyage.querySelector('.voyage-logs');

    // Trajectoire : une orbite autour de la carte. p va de 0 à 1 pendant la croisière.
    // spin (en radians) : rotation en plus, ajoutée par le module 3D pour que le vaisseau tourne tout le temps.
    // Renvoie x, y (fraction de l'écran) et z (profondeur : -1 = derrière la carte, +1 = devant).
    function flightPath(p, spin = 0) {
        const box = logsBox.getBoundingClientRect();
        const cx = (box.left + box.width / 2) / innerWidth;
        const cy = (box.top + box.height / 2) / innerHeight;
        const rx = Math.min(0.42, box.width / 2 / innerWidth + 0.14);   // assez large pour contourner la carte
        const ry = Math.min(0.2, box.height / 2 / innerHeight + 0.06);  // orbite vue un peu du dessus
        const theta = Math.PI + p * Math.PI * 3 + spin;                 // 1,5 tour, départ à gauche, fin à droite
        const spiral = 1 + 2.2 * (1 - Math.min(1, p / 0.12)) ** 2;     // il arrive de loin en spirale
        return {
            x: cx + rx * spiral * Math.cos(theta),
            y: cy + ry * Math.sin(theta),
            z: Math.sin(theta),
        };
    }

    // le module 3D recalcule le trajet lui-même à chaque image, pour suivre la courbe sans la couper
    window.voyagePath = flightPath;

    // Les 80 % du début : croisière avec les étapes. Les 20 % de la fin : départ vers l'écran.
    const CRUISE = 0.8;

    let active = -1;
    let jumped = false;
    let lastY = scrollY;
    let thrust = 1;
    let ticking = false;

    function update() {
        ticking = false;
        const r = voyage.getBoundingClientRect();
        const travel = r.height - innerHeight;
        const p = Math.min(1, Math.max(0, -r.top / travel));
        // approche : 1 tant que la section est encore loin sous l'écran, 0 quand son haut atteint le haut de l'écran
        // (calé sur la vraie distance depuis le haut de la page : tout en haut, il vaut exactement 1 et le vaisseau est hors écran)
        const fromPageTop = Math.max(1, Math.min(r.top + scrollY, innerHeight * 1.5));
        const approach = Math.min(1, Math.max(0, r.top / fromPageTop));

        // vitesse de défilement -> les flammes des réacteurs s'allongent
        const speed = Math.abs(scrollY - lastY);
        lastY = scrollY;
        thrust += (Math.min(2.4, 1 + speed * 0.03) - thrust) * 0.3;

        const cruise = Math.min(1, p / CRUISE);
        const depart = Math.max(0, (p - CRUISE) / (1 - CRUISE));

        const { x, y, z } = flightPath(cruise);
        const next = flightPath(Math.min(1, cruise + 0.002)); // point suivant : sert à orienter le nez
        const angle = Math.atan2((next.y - y) * innerHeight, (next.x - x) * innerWidth) * (180 / Math.PI);
        const w = ship.offsetWidth, h = ship.offsetHeight;
        ship.style.transform =
            `translate3d(${x * innerWidth - w / 2}px, ${y * innerHeight - h / 2}px, 0) rotate(${angle}deg) scale(${1 + z * 0.2})`;
        // vaisseau 3D (Voyage3D.js) : même trajet, il s'occupe du rendu
        window.voyage3D?.update({ cruise, thrust, depart, approach });
        // devant la carte quand il passe du côté de l'écran, ou pendant le départ
        // (avec la 3D, c'est Voyage3D.js qui décide, d'après la vraie position du vaisseau)
        if (!window.voyage3D) voyage.classList.toggle('is-front', z > 0 || depart > 0.02);
        voyage.style.setProperty('--thrust', thrust.toFixed(2));
        voyage.style.setProperty('--voyage', p.toFixed(4));
        // pendant que le vaisseau traverse l'écran, le titre, la carte et la jauge s'effacent : transition propre vers la suite
        const f = Math.min(1, Math.max(0, (depart - 0.7) / 0.3));
        voyage.style.setProperty('--fade', (1 - f * f * (3 - 2 * f)).toFixed(3));

        // étape affichée
        const index = Math.min(steps - 1, Math.floor(cruise * steps));
        if (index !== active) {
            logs.forEach((log, i) => {
                log.classList.toggle('is-active', i === index);
                log.classList.toggle('is-past', i < index);
            });
            // petit tir de laser à chaque changement d'étape
            if (active !== -1) {
                laser.classList.remove('is-firing');
                void laser.offsetWidth;
                laser.classList.add('is-firing');
                window.voyage3D?.fire();
            }
            active = index;
        }

        // fin du voyage : saut en hyperespace (les étoiles du fond s'étirent)
        if (p > 0.97 && !jumped) { jumped = true; dispatchEvent(new Event('hyperspace')); }
        if (p < 0.9) jumped = false;

        // les flammes retombent doucement quand on arrête de défiler
        if (thrust > 1.02) requestTick();
    }

    function requestTick() {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(update);
    }

    // le module 3D se charge après : on lui envoie tout de suite la position actuelle
    addEventListener('voyage3d-ready', () => { active = -1; requestTick(); });
    addEventListener('scroll', requestTick, { passive: true });
    addEventListener('resize', requestTick);
    update();
})();
