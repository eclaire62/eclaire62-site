// starfield.js : fond noir étoilé « Noir infini » (d'après Fun.js d'eclaire62-site).
// Hyperespace permanent : étoiles blanches teintées qui filent en traînées, étoiles colorées
// lumineuses et rares, nébuleuse discrète, démarrage en douceur, apparition en fondu.
// Le scroll et l'appui long accélèrent, le point de fuite suit la souris (ou l'inclinaison
// du téléphone), et dispatchEvent(new Event('hyperspace')) déclenche un saut.
//
// Utilisation simple :   <script src="starfield.js" defer></script>
// Avec réglages :        <script>window.starfieldOptions = { life: 3000, nebula: false };</script>
//                        <script src="starfield.js" defer></script>
// En manuel :            <script src="starfield.js" defer data-manual></script>
//                        puis  const sf = Starfield.init({ ... });  sf.set({ life: 2000 }); sf.hyperspace();
//
// Le canvas utilisé est le premier <canvas class="stars"> de la page ; sinon il est créé
// (fixe, plein écran, z-index -1). Dans ce cas, mets le fond noir sur <html>, pas sur <body> :
// un fond sur body recouvrirait le canvas.
(() => {
    const DEFAULTS = {
        life: 4000,          // durée de vie d'une étoile blanche (ms), à la vitesse de croisière
        colorLife: 500,      // durée de vie d'une étoile colorée (ms)
        cruise: 5,           // vitesse de croisière (référence du boost)
        maxWarp: 18,         // vitesse max (scroll, saut en hyperespace)
        holdWarp: 14,        // vitesse pendant un appui long
        trail: 4,            // longueur des traînées
        density: 1,          // multiplicateur du nombre d'étoiles
        colorRatio: 0.06,    // part des étoiles colorées
        colors: [            // étoiles colorées (r,g,b)
            '167,139,250', '244,114,182', '251,191,36', '34,211,238', '74,222,128', '129,140,248',
        ],
        tints: [             // teintes des étoiles « blanches » : [r,g,b, poids]
            ['255,255,255', 0.6], ['200,220,255', 0.28], ['255,232,200', 0.12],
        ],
        color: 'white',      // 'white' ou 'auto' (couleur du texte, suit le thème clair/sombre)
        nebula: true,        // nappes de couleur floues derrière les étoiles
        nebulaColors: ['124,58,237', '6,182,212', '236,72,153'],
        nebulaOpacity: 0.14,
        intro: 1600,         // démarrage : du ciel immobile à la croisière (ms), 0 = aucun
        fadeIn: 500,         // fondu d'apparition des nouvelles étoiles (ms)
        mouse: true,         // le point de fuite suit la souris
        tilt: true,          // sur mobile, il suit l'inclinaison du téléphone
        hold: true,          // appui long = accélération
    };

    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = matchMedia('(pointer: fine)').matches;
    const lowPower = (navigator.hardwareConcurrency || 8) <= 4
        || (navigator.deviceMemory || 8) <= 4
        || !!navigator.connection?.saveData;
    const LEVELS = 8;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

    // Sprite de halo (dégradé radial) dessiné une seule fois par couleur, puis réutilisé
    const spriteCache = new Map();
    function sprite(rgb, stops) {
        const key = rgb + stops;
        let c = spriteCache.get(key);
        if (c) return c;
        c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d');
        const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        for (const [at, a] of stops) grad.addColorStop(at, `rgba(${rgb},${a})`);
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
        spriteCache.set(key, c);
        return c;
    }
    const HALO = [[0, 1], [0.35, 0.36], [1, 0]];
    const CLOUD = [[0, 1], [0.4, 0.45], [0.75, 0.12], [1, 0]];

    function init(userOpts = {}) {
        const o = { ...DEFAULTS, ...userOpts };

        let canvas = document.querySelector('canvas.stars');
        if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.className = 'stars';
            canvas.setAttribute('aria-hidden', 'true');
            Object.assign(canvas.style, {
                position: 'fixed', inset: '0', width: '100%', height: '100%',
                zIndex: '-1', pointerEvents: 'none', background: '#000',
            });
            document.body.prepend(canvas);
        }
        const ctx = canvas.getContext('2d');
        const MAX_DPR = lowPower || innerWidth < 768 ? 1.5 : 2;

        let W = 0, H = 0;
        let warp = o.cruise;
        let lastScroll = scrollY;
        let running = false;
        let holding = false;
        let time = 0;
        let starRGB = '255,255,255';
        let lightMode = false; // étoiles sombres sur fond clair : pas de mélange additif ni de nébuleuse
        const center = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
        const buckets = o.tints.map(() => Array.from({ length: LEVELS }, () => []));
        const glow = [];

        // nébuleuse : 3 nappes qui dérivent très lentement
        const clouds = o.nebulaColors.map((c, i) => ({
            c, ph: i * 2.1 + Math.random(), sp: 0.00003 + Math.random() * 0.00002, size: 0.55 + Math.random() * 0.25,
        }));

        function pickTint() {
            let r = Math.random() * o.tints.reduce((s, t) => s + t[1], 0);
            for (let i = 0; i < o.tints.length; i++) if ((r -= o.tints[i][1]) <= 0) return i;
            return 0;
        }
        function reset(s, z, age) {
            s.x = Math.random(); s.y = Math.random(); s.z = z; s.age = age;
            s.c = Math.random() < o.colorRatio ? o.colors[(Math.random() * o.colors.length) | 0] : null;
            s.tint = pickTint();
            s.tw = Math.random() * Math.PI * 2;
            return s;
        }
        let stars = [];
        function buildStars() {
            const area = screen.width * screen.height;
            const count = Math.round(Math.min(450, Math.max(120, area / 4000)) * o.density * (lowPower ? 0.5 : 1));
            stars = Array.from({ length: count }, () => reset({}, Math.random(), o.fadeIn));
        }
        buildStars();

        function resize(force) {
            if (force !== true && innerWidth === W && Math.abs(innerHeight - H) < 160) return;
            const dpr = Math.min(MAX_DPR, devicePixelRatio || 1);
            W = innerWidth; H = innerHeight;
            canvas.width = Math.round(W * dpr);
            canvas.height = Math.round(H * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (reduceMotion) draw(0);
        }

        function readColor() {
            if (o.color === 'auto') {
                const m = getComputedStyle(document.body).color.match(/\d+/g);
                if (m) starRGB = m.slice(0, 3).join(',');
                const [r, g, b] = starRGB.split(',').map(Number);
                lightMode = (0.299 * r + 0.587 * g + 0.114 * b) < 128;
            } else {
                starRGB = '255,255,255';
                lightMode = false;
            }
            if (reduceMotion) draw(0);
        }

        function draw(dt) {
            time += dt;
            const target = holding ? Math.max(o.cruise, o.holdWarp) : o.cruise;
            warp = target + (warp - target) * 0.94;
            center.x += (center.tx - center.x) * 0.04;
            center.y += (center.ty - center.y) * 0.04;
            const cx = W * center.x, cy = H * center.y;

            // démarrage : vitesse de 0 à la croisière ; reduced motion : ciel immobile
            const introK = reduceMotion ? 0 : (o.intro > 0 ? ease(Math.min(1, time / o.intro)) : 1);
            const speed = (0.98 / o.life) * ((1 + warp) / (1 + o.cruise)) * introK;
            const colorBoost = o.life / o.colorLife;
            for (const t of buckets) for (const b of t) b.length = 0;
            glow.length = 0;

            for (const s of stars) {
                const sp = s.c ? speed * colorBoost : speed;
                s.z -= sp * dt;
                s.age += dt;
                if (s.z <= 0.02) reset(s, 1, 0);
                const k = 0.5 / s.z;
                const x = cx + (s.x - 0.5) * W * k;
                const y = cy + (s.y - 0.5) * H * k;
                if (x < 0 || x > W || y < 0 || y > H) continue;
                const t = 1 - s.z;
                const fade = o.fadeIn > 0 ? Math.min(1, s.age / o.fadeIn) : 1;
                const pk = 0.5 / Math.min(1, s.z + sp * 16 * o.trail);
                const px = cx + (s.x - 0.5) * W * pk;
                const py = cy + (s.y - 0.5) * H * pk;
                if (s.c) {
                    glow.push(s, x, y, px, py, t, fade);
                } else {
                    const bright = Math.min(1, t * 1.4) * fade;
                    if (bright < 0.03) continue;
                    const level = Math.min(LEVELS - 1, (bright * LEVELS) | 0);
                    buckets[lightMode ? 0 : s.tint][level].push(x, y, px, py);
                }
            }

            ctx.clearRect(0, 0, W, H);
            ctx.lineCap = 'round';

            // 1. nébuleuse (sprites pré-dessinés, mélange additif)
            if (o.nebula && !lightMode) {
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = o.nebulaOpacity * (reduceMotion ? 1 : Math.min(1, time / 1200));
                const big = Math.max(W, H);
                for (const c of clouds) {
                    const a = time * c.sp + c.ph;
                    const nx = W * (0.5 + 0.38 * Math.sin(a)), ny = H * (0.5 + 0.32 * Math.cos(a * 1.3));
                    const r = big * c.size;
                    ctx.drawImage(sprite(c.c, CLOUD), nx - r, ny - r, r * 2, r * 2);
                }
            }

            // 2. étoiles teintées : 8 niveaux × teintes = quelques dessins par image
            ctx.globalCompositeOperation = 'source-over';
            for (let ti = 0; ti < buckets.length; ti++) {
                ctx.strokeStyle = `rgb(${lightMode ? starRGB : o.tints[ti][0]})`;
                for (let l = 0; l < LEVELS; l++) {
                    const b = buckets[ti][l];
                    if (!b.length) continue;
                    ctx.globalAlpha = 0.75 * (l + 1) / LEVELS;
                    ctx.lineWidth = Math.max(0.6, ((l + 1) / LEVELS) * 1.6);
                    ctx.beginPath();
                    for (let i = 0; i < b.length; i += 4) { ctx.moveTo(b[i + 2], b[i + 3]); ctx.lineTo(b[i], b[i + 1]); }
                    ctx.stroke();
                }
            }

            // 3. étoiles colorées : halo pré-dessiné + traînée dégradée + cœur brillant
            ctx.globalCompositeOperation = lightMode ? 'source-over' : 'lighter';
            for (let i = 0; i < glow.length; i += 7) {
                const s = glow[i], x = glow[i + 1], y = glow[i + 2], px = glow[i + 3], py = glow[i + 4], t = glow[i + 5];
                const a = Math.min(1, t * 1.3) * glow[i + 6] * (0.75 + 0.25 * Math.sin(time * 0.006 + s.tw));
                if (a < 0.02) continue;
                const r = Math.max(1, t * 3.6);
                const hr = r * 7;
                ctx.globalAlpha = 0.7 * a;
                ctx.drawImage(sprite(s.c, HALO), x - hr, y - hr, hr * 2, hr * 2);

                const lg = ctx.createLinearGradient(px, py, x, y);
                lg.addColorStop(0, `rgba(${s.c},0)`);
                lg.addColorStop(1, `rgba(${s.c},1)`);
                ctx.globalAlpha = a;
                ctx.strokeStyle = lg;
                ctx.lineWidth = r * 2;
                ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();

                ctx.fillStyle = lightMode ? `rgb(${s.c})` : '#fff';
                ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        }

        let prev = 0;
        function frame(now) {
            if (document.hidden) { running = false; return; }
            draw(Math.min(100, now - prev));
            prev = now;
            requestAnimationFrame(frame);
        }
        function start() {
            if (running || reduceMotion || document.hidden) return;
            running = true;
            prev = performance.now();
            requestAnimationFrame(frame);
        }

        addEventListener('resize', resize);
        resize(true);
        readColor();
        if (o.color === 'auto') {
            new MutationObserver(readColor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
            matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readColor);
        }

        addEventListener('scroll', () => {
            warp = Math.min(o.maxWarp, warp + Math.abs(scrollY - lastScroll) * 0.04);
            lastScroll = scrollY;
        }, { passive: true });

        // point de fuite : souris sur ordinateur…
        if (finePointer && o.mouse) {
            addEventListener('pointermove', (e) => {
                center.tx = 0.5 + (e.clientX / W - 0.5) * 0.15;
                center.ty = 0.5 + (e.clientY / H - 0.5) * 0.15;
            }, { passive: true });
        }
        // … inclinaison du téléphone sur mobile (iOS demande l'autorisation au premier toucher)
        if (!finePointer && o.tilt && 'DeviceOrientationEvent' in window) {
            const onTilt = (e) => {
                if (e.gamma == null) return;
                center.tx = 0.5 + clamp(e.gamma / 30, -1, 1) * 0.1;
                center.ty = 0.5 + clamp((e.beta - 45) / 30, -1, 1) * 0.1;
            };
            if (typeof DeviceOrientationEvent.requestPermission === 'function') {
                addEventListener('pointerdown', () => {
                    DeviceOrientationEvent.requestPermission()
                        .then((p) => { if (p === 'granted') addEventListener('deviceorientation', onTilt); })
                        .catch(() => {});
                }, { once: true });
            } else {
                addEventListener('deviceorientation', onTilt);
            }
        }

        // appui long (0,25 s) : accélération tant qu'on reste appuyé
        if (o.hold) {
            let timer = 0;
            const release = () => { clearTimeout(timer); holding = false; };
            addEventListener('pointerdown', (e) => {
                if (e.button > 0) return;
                clearTimeout(timer);
                timer = setTimeout(() => { holding = true; }, 250);
            }, { passive: true });
            addEventListener('pointerup', release);
            addEventListener('pointercancel', release);
            addEventListener('blur', release);
        }

        addEventListener('hyperspace', () => { warp = o.maxWarp; });
        document.addEventListener('visibilitychange', start);
        start();

        return {
            options: o,
            hyperspace() { warp = o.maxWarp; },
            set(next) {
                const density = o.density;
                Object.assign(o, next);
                if (o.density !== density) buildStars();
                readColor();
            },
        };
    }

    window.Starfield = { init, defaults: DEFAULTS };

    const script = document.currentScript;
    if (!script || !('manual' in script.dataset)) {
        const go = () => { window.starfield = init(window.starfieldOptions || {}); };
        if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
    }
})();
