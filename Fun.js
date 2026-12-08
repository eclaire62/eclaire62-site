// Fun.js : toutes les animations « pour le plaisir ». Retirer ce fichier laisse un site 100 % fonctionnel.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(pointer: fine)').matches;
const docRoot = document.documentElement;
const rand = (min, max) => min + Math.random() * (max - min);
const COLORS = ['#7c3aed', '#ec4899', '#f59e0b', '#06b6d4', '#22c55e'];

// Appareil modeste (peu de cœurs, peu de mémoire, économie de données) : on allège les effets
const lowPower = (navigator.hardwareConcurrency || 8) <= 4
    || (navigator.deviceMemory || 8) <= 4
    || !!navigator.connection?.saveData;

// La réfraction SVG derrière la barre ne fonctionne que dans les navigateurs Chromium (Chrome, Edge, Opera)
const isChromium = !!navigator.userAgentData?.brands?.some((b) => /Chromium/.test(b.brand));
if (isChromium && !lowPower) docRoot.classList.add('can-refract');

// En ligne, Netlify ajoute son badge « Powered by Netlify » (script /.netlify/scripts/hud) : on lui laisse la place
// pendant le chargement, puis on le retire une fois la page chargée (et on rend la place au site).
if (document.querySelector('script[src*="/.netlify/scripts/hud"]')) {
    docRoot.classList.add('has-nf-badge');
    const NF_FRAMES = '#nl-badge-frame, #nl-hud-frame';
    const removeBadge = () => {
        document.querySelectorAll(NF_FRAMES).forEach((el) => el.remove());
        docRoot.classList.remove('has-nf-badge');
    };
    addEventListener('load', () => {
        removeBadge();
        // le script de Netlify est asynchrone : s'il ajoute son badge un peu plus tard, on le retire aussi
        const watch = new MutationObserver(() => { if (document.querySelector(NF_FRAMES)) removeBadge(); });
        watch.observe(document.body, { childList: true });
        setTimeout(() => watch.disconnect(), 15000);
    }, { once: true });
}

/* ---------- 1. Champ d'étoiles « Noir infini » en fond : voir starfield.js ---------- */

/* ---------- 1 bis. Grille de fond nette et immobile, même en zoomant / dézoomant ---------- */
// En CSS, un trait de 1px tombe entre deux pixels de l'écran dès que le zoom n'est pas 100 % :
// le navigateur l'arrondit (traits qui disparaissent, scintillent, moirés). Ici on dessine
// chaque trait sur des pixels entiers de l'écran, et on garde la même taille de case à l'écran
// quel que soit le zoom : la grille ne bouge plus.
(() => {
    const holder = document.querySelector('.grid-lines');
    if (!holder) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    holder.append(canvas);
    holder.classList.add('is-canvas');

    const baseDpr = devicePixelRatio || 1;   // échelle au chargement (zoom 100 %)
    let lastKey = '';

    function draw() {
        const dpr = devicePixelRatio || 1;
        // une case du canvas = exactement un pixel de l'écran (aucun étirement, donc aucun flou)
        const w = Math.ceil(innerWidth * dpr), h = Math.ceil(innerHeight * dpr);
        canvas.style.width = `${w / dpr}px`;
        canvas.style.height = `${h / dpr}px`;
        const color = getComputedStyle(holder).color;
        const key = `${w}x${h}@${dpr}:${color}`;
        if (key === lastKey) return;      // rien n'a changé : on ne redessine pas
        lastKey = key;

        canvas.width = w;
        canvas.height = h;
        // tailles en pixels de l'ÉCRAN, fixées au chargement : 64 px de case, trait de 1 px
        const step = Math.max(8, Math.round(64 * baseDpr));
        const line = Math.max(1, Math.round(baseDpr));
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = color;
        for (let x = 0; x < w; x += step) ctx.fillRect(x, 0, line, h);
        for (let y = 0; y < h; y += step) ctx.fillRect(0, y, w, line);
    }

    // le zoom déclenche « resize » ; le thème change la couleur
    addEventListener('resize', draw);
    new MutationObserver(draw).observe(docRoot, { attributes: true, attributeFilter: ['data-theme'] });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
    draw();
})();

/* ---------- 2. Titre découpé en lettres qui sautent au survol ---------- */
(() => {
    const title = document.querySelector('.title');
    if (!title) return;
    const text = title.textContent.trim();
    title.setAttribute('aria-label', text);
    title.textContent = '';
    [...text].forEach((ch, i) => {
        const span = document.createElement('span');
        span.className = 'char';
        span.textContent = ch;
        span.setAttribute('aria-hidden', 'true');
        span.style.setProperty('--i', i);
        span.addEventListener('pointerenter', () => {
            span.classList.remove('is-jumping');
            void span.offsetWidth; // relance l'animation
            span.classList.add('is-in', 'is-jumping');
        });
        span.addEventListener('animationend', (e) => {
            if (e.animationName === 'char-in') span.classList.add('is-in');
            if (e.animationName === 'char-jump') span.classList.remove('is-jumping');
        });
        title.append(span);
    });
})();

/* ---------- 3. Machine à écrire dans le sous-titre ---------- */
(() => {
    const el = document.querySelector('.typed');
    if (!el || reduceMotion) return;
    // Les métiers / facettes qui défilent : à personnaliser !
    const words = ['Développeur', 'Dev React', 'Codeur Python', 'Pilote de l’espace', 'Bidouilleur web'];
    let w = 0, c = words[0].length, deleting = true;
    setTimeout(function loop() {
        const word = words[w];
        c += deleting ? -1 : 1;
        el.textContent = word.slice(0, c);
        let delay = deleting ? 45 : 90;
        if (!deleting && c === word.length) { deleting = true; delay = 1800; }
        else if (deleting && c === 0) { deleting = false; w = (w + 1) % words.length; delay = 300; }
        setTimeout(loop, delay);
    }, 2600);
})();

/* ---------- 4. Curseur personnalisé ---------- */
if (finePointer && !reduceMotion) {
    const dot = Object.assign(document.createElement('div'), { className: 'cursor-dot' });
    const ring = Object.assign(document.createElement('div'), { className: 'cursor-ring' });
    document.body.append(dot, ring);
    docRoot.classList.add('has-cursor'); // cache la souris système
    let mx = -100, my = -100, rx = mx, ry = my;
    const setOut = (out) => { dot.classList.toggle('is-out', out); ring.classList.toggle('is-out', out); };
    setOut(true);
    document.addEventListener('mouseleave', () => setOut(true));
    addEventListener('blur', () => setOut(true));
    addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        setOut(false);
        mx = e.clientX; my = e.clientY;
        dot.style.transform = `translate(${mx}px, ${my}px)`;
        ring.classList.toggle('is-hover', !!e.target.closest('a, button, select, input, .title'));
    });
    addEventListener('pointerdown', () => ring.classList.add('is-down'));
    addEventListener('pointerup', () => ring.classList.remove('is-down'));
    (function follow() {
        rx += (mx - rx) * 0.35; ry += (my - ry) * 0.35;
        ring.style.transform = `translate(${rx}px, ${ry}px)`;
        requestAnimationFrame(follow);
    })();
}

/* ---------- 5. Boutons magnétiques ---------- */
if (finePointer && !reduceMotion) {
    document.querySelectorAll('[data-magnetic]').forEach((el) => {
        el.addEventListener('pointermove', (e) => {
            const r = el.getBoundingClientRect();
            const x = (e.clientX - r.left - r.width / 2) * 0.12;
            const y = (e.clientY - r.top - r.height / 2) * 0.15;
            el.style.transform = `translate(${x}px, ${y}px)`;
        });
        el.addEventListener('pointerleave', () => { el.style.transform = ''; });
    });
}

/* ---------- 6. Tilt 3D : cartes ---------- */
if (finePointer && !reduceMotion) {
    document.querySelectorAll('.card').forEach((card) => {
        card.addEventListener('pointermove', (e) => {
            const r = card.getBoundingClientRect();
            const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
            card.style.setProperty('--mx', `${px * 100}%`);
            card.style.setProperty('--my', `${py * 100}%`);
            card.style.setProperty('--ry', `${(px - 0.5) * 6}deg`);
            card.style.setProperty('--rx', `${(0.5 - py) * 6}deg`);
        });
        card.addEventListener('pointerleave', () => {
            card.style.setProperty('--rx', '0deg');
            card.style.setProperty('--ry', '0deg');
        });
    });
}

/* ---------- 7. Nav : pastille qui glisse sous le lien survolé ---------- */
(() => {
    const nav = document.querySelector('.bar nav');
    const pill = nav?.querySelector('.nav-pill');
    if (!pill) return;
    nav.querySelectorAll('a').forEach((a) => {
        const show = () => {
            pill.style.setProperty('--pill-x', `${a.offsetLeft}px`);
            pill.style.setProperty('--pill-w', `${a.offsetWidth}px`);
            pill.style.top = `${a.offsetTop}px`;
            nav.classList.add('has-pill');
        };
        a.addEventListener('pointerenter', show);
        a.addEventListener('focus', show);
    });
    nav.addEventListener('pointerleave', () => nav.classList.remove('has-pill'));
    nav.addEventListener('focusout', () => nav.classList.remove('has-pill'));
})();

/* ---------- 8. Scroll : barre de progression, capsule compacte, révélations, fusée ---------- */
(() => {
    const bar = document.querySelector('.bar');
    const toTop = document.querySelector('.to-top');
    const onScroll = () => {
        const max = docRoot.scrollHeight - innerHeight;
        docRoot.style.setProperty('--progress', max > 0 ? (scrollY / max).toFixed(4) : 0);
        bar?.classList.toggle('is-scrolled', scrollY > 40);
        toTop?.classList.toggle('is-visible', scrollY > innerHeight * 0.6);
    };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    toTop?.addEventListener('click', () => {
        toTop.classList.add('is-launching');
        scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
        setTimeout(() => toTop.classList.remove('is-launching'), 900);
    });

    const reveals = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) return;
    reveals.forEach((el) => el.classList.add('is-hidden'));
    const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            const el = entry.target;
            if (entry.isIntersecting) {
                el.classList.remove('is-hidden');
                // data-reveal="repeat" : l'apparition se rejoue à chaque passage, sinon une seule fois
                if (el.dataset.reveal !== 'repeat') io.unobserve(el);
            } else if (el.dataset.reveal === 'repeat') {
                el.classList.add('is-hidden');
            }
        });
    }, { threshold: 0.15 });
    reveals.forEach((el) => io.observe(el));
})();

/* ---------- 9. Marquee infini : chaque techno qui sort à gauche revient au bout de la file ---------- */
// Animé en JS (et plus en CSS) pour s'adapter à la largeur réelle de l'écran, même après un zoom ou un redimensionnement.
(() => {
    const track = document.querySelector('.marquee-track');
    const band = track?.parentElement;
    if (!track || reduceMotion) return;
    const originals = [...track.children];
    track.classList.add('is-js'); // coupe l'animation CSS

    const addCopy = () => originals.forEach((li) => {
        const clone = li.cloneNode(true);
        clone.setAttribute('aria-hidden', 'true');
        track.append(clone);
    });
    const setWidth = () => originals.reduce((sum, li) => sum + li.offsetWidth, 0);

    // assez d'éléments pour couvrir tout le bandeau + une liste d'avance (aucun trou, quelle que soit la largeur)
    function fill() {
        const needed = band.clientWidth + setWidth() + 200;
        while (track.scrollWidth < needed) addCopy();
    }

    let x = 0, last = 0, running = false, visible = false, paused = false;
    function frame(now) {
        if (!visible || document.hidden) { running = false; return; }
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!paused) {
            const speed = setWidth() / 22; // même vitesse qu'avant : une liste complète en 22 s
            x -= speed * dt;
            // dès que le premier élément est entièrement sorti à gauche, il passe au bout de la file
            let first = track.firstElementChild;
            while (first && -x >= first.offsetWidth) {
                x += first.offsetWidth;
                track.append(first);
                first = track.firstElementChild;
            }
            track.style.transform = `translate3d(${x}px, 0, 0)`;
        }
        requestAnimationFrame(frame);
    }
    function start() {
        if (running || !visible || document.hidden) return;
        running = true;
        last = performance.now();
        requestAnimationFrame(frame);
    }

    // pause au survol (souris uniquement)
    if (finePointer) {
        band.addEventListener('pointerenter', () => { paused = true; });
        band.addEventListener('pointerleave', () => { paused = false; });
    }
    // on n'anime que quand le bandeau est à l'écran
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; start(); }).observe(band);
    document.addEventListener('visibilitychange', start);
    new ResizeObserver(fill).observe(band); // zoom, rotation du téléphone, fenêtre redimensionnée…
    document.fonts?.ready.then(fill);      // la police change la largeur des textes
    fill();
})();

/* ---------- 11. Confettis sur le CTA + étincelles à chaque clic ---------- */
function burst(x, y, count, className, spread) {
    if (reduceMotion) return;
    for (let i = 0; i < count; i++) {
        const p = document.createElement('span');
        p.className = className;
        const angle = rand(0, Math.PI * 2);
        const dist = rand(spread * 0.4, spread);
        p.style.left = `${x}px`;
        p.style.top = `${y}px`;
        p.style.background = COLORS[i % COLORS.length];
        p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
        p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
        // confettis : petite gerbe vers le haut puis chute courte, ils restent autour du bouton
        p.style.setProperty('--up', `${-rand(40, spread)}px`);
        p.style.setProperty('--down', `${rand(20, 70)}px`);
        p.style.setProperty('--rot', `${rand(-360, 360)}deg`);
        p.addEventListener('animationend', () => p.remove());
        document.body.append(p);
    }
}

document.querySelector('.cta')?.addEventListener('click', (e) => burst(e.clientX, e.clientY, 28, 'confetti', 110));
addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.cta')) burst(e.clientX, e.clientY, 8, 'spark', 28);
});

/* ---------- 12. Horloge qui « tique » ---------- */
(() => {
    const time = document.querySelector('.current-time');
    if (!time || reduceMotion) return;
    new MutationObserver(() => {
        time.classList.remove('tick');
        void time.offsetWidth;
        time.classList.add('tick');
    }).observe(time, { childList: true, characterData: true, subtree: true });
})();

/* ---------- 13. Code Konami : mode fête + pluie spatiale ---------- */
(() => {
    const code = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
    let pos = 0;
    addEventListener('keydown', (e) => {
        const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        pos = key === code[pos] ? pos + 1 : (key === code[0] ? 1 : 0);
        if (pos < code.length) return;
        pos = 0;
        document.body.classList.toggle('party');
        if (reduceMotion) return;
        const emojis = ['🚀', '🛸', '⭐', '🪐', '☄️', '✨'];
        for (let i = 0; i < 60; i++) {
            const cat = document.createElement('span');
            cat.className = 'rain-cat';
            cat.textContent = emojis[i % emojis.length];
            cat.style.left = `${rand(0, 100)}vw`;
            cat.style.animationDuration = `${rand(2, 4.5)}s`;
            cat.style.animationDelay = `${rand(0, 1.5)}s`;
            cat.style.setProperty('--rot', `${rand(-540, 540)}deg`);
            cat.addEventListener('animationend', () => cat.remove());
            document.body.append(cat);
        }
    });
})();
