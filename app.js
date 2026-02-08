// ============================================================
// AnimeMatch - Akinator-style Anime Recommendation Engine
// ============================================================

const JIKAN = 'https://api.jikan.moe/v4';
const STORAGE_KEY = 'animematch_profile';
const TOTAL_ROUNDS = 8;

// ============================================================
// CONFIGURATION
// ============================================================

const GENRE_CATEGORIES = [
    { id: 'action',  name: 'Action / Aventure', icon: '\u{1F525}', desc: 'Combats, adr\u00e9naline', genreIds: [1, 2] },
    { id: 'romance', name: 'Romance',           icon: '\u{1F496}', desc: 'Amour, \u00e9motions',      genreIds: [22] },
    { id: 'mystery', name: 'Myst\u00e8re / Thriller', icon: '\u{1F52E}', desc: 'Suspense, intrigues', genreIds: [7, 41] },
    { id: 'scifi',   name: 'Science-Fiction',    icon: '\u{1F680}', desc: 'Futur, technologie',   genreIds: [24] },
    { id: 'comedy',  name: 'Com\u00e9die',            icon: '\u{1F604}', desc: 'Rire, bonne humeur',  genreIds: [4] },
    { id: 'drama',   name: 'Drame / Vie',       icon: '\u{1F338}', desc: 'Profondeur, r\u00e9flexion', genreIds: [8, 36] },
    { id: 'fantasy', name: 'Fantaisie',          icon: '\u2728',    desc: 'Magie, mondes \u00e9piques', genreIds: [10] },
    { id: 'horror',  name: 'Horreur / Dark',     icon: '\u{1F319}', desc: 'Frissons, surnaturel', genreIds: [14, 37] },
];

const PREFERENCE_QUESTIONS = [
    {
        question: 'Tu pr\u00e9f\u00e8res les animes...',
        options: [
            { icon: '\u26A1', label: 'Courts et intenses', desc: '12-26 \u00e9pisodes', key: 'length', value: 'short' },
            { icon: '\u{1F30A}', label: 'Longs et immersifs', desc: '50+ \u00e9pisodes', key: 'length', value: 'long' },
        ]
    },
    {
        question: 'C\u00f4t\u00e9 ambiance...',
        options: [
            { icon: '\u2600\uFE0F', label: 'L\u00e9ger et fun', desc: 'Bonne humeur', key: 'mood', value: 'light' },
            { icon: '\u{1F311}', label: 'Sombre et profond', desc: 'Intense', key: 'mood', value: 'dark' },
        ]
    },
    {
        question: 'Ton \u00e9poque pr\u00e9f\u00e9r\u00e9e...',
        options: [
            { icon: '\u{1F195}', label: 'R\u00e9cents (2015+)', desc: 'Animation moderne', key: 'era', value: 'modern' },
            { icon: '\u{1F3AC}', label: 'Classiques', desc: 'Les l\u00e9gendes', key: 'era', value: 'classic' },
        ]
    },
];

const PERSONALITIES = [
    { name: 'Strat\u00e8ge de l\'Ombre',      icon: '\u{1F9E0}', desc: 'Les intrigues complexes et retournements de situation te font vibrer.', genres: [7, 41] },
    { name: 'Guerrier \u00c9pique',            icon: '\u2694\uFE0F', desc: 'L\'action et les combats font battre ton c\u0153ur plus vite.', genres: [1, 2] },
    { name: '\u00c2me Romantique',             icon: '\u{1F496}', desc: 'Les belles histoires d\'amour te transportent.', genres: [22] },
    { name: 'R\u00eaveur Cosmique',            icon: '\u{1F680}', desc: 'La science-fiction et les mondes futuristes te fascinent.', genres: [24] },
    { name: 'Explorateur Fantastique',  icon: '\u2728',    desc: 'Les mondes magiques et aventures \u00e9piques sont ton terrain de jeu.', genres: [10] },
    { name: 'Philosophe Tranquille',    icon: '\u{1F338}', desc: 'Les histoires de vie et r\u00e9flexions profondes t\'apaisent.', genres: [36, 8] },
    { name: 'Humoriste D\u00e9cal\u00e9',      icon: '\u{1F602}', desc: 'Le rire est ton meilleur anime-dicament.', genres: [4] },
    { name: 'Chasseur de Frissons',     icon: '\u{1F47B}', desc: 'L\'horreur et le surnaturel t\'attirent irr\u00e9m\u00e9diablement.', genres: [14, 37] },
];

const ADJACENT_GENRES = {
    1: [2,37,24], 2: [1,10,24], 4: [36,8,22], 7: [41,24,37], 8: [36,22,7],
    10: [2,1,37], 14: [37,41,7], 22: [8,4,36], 24: [10,1,7], 36: [8,22,4],
    37: [14,10,1], 41: [7,14,8],
};

const AVATAR_COLORS = ['#e94560','#7c3aed','#0891b2','#059669','#eab308','#ec4899','#6366f1','#dc2626'];

// Round pattern: alternates anime picks and preference questions
const ROUND_TYPES = [
    'pick',   // Popular from selected genres
    'pick',   // From top genre
    'pref',   // Preference question 1
    'pick',   // Refined picks
    'pick',   // Wildcard / adjacent genre
    'pref',   // Preference question 2
    'pick',   // Deep refined
    'pref',   // Preference question 3
];

// ============================================================
// STATE
// ============================================================

const state = {
    profile: null,
    selectedGenres: [],     // GENRE_CATEGORIES items
    round: 0,
    pickedAnimes: [],       // Animes user clicked during game
    skippedRounds: 0,
    preferences: {},        // { length, mood, era }
    genreScores: {},        // genreId -> score
    animePools: {},         // genreId -> [anime]
    seenIds: new Set(),
    animeCache: new Map(),
    recommendations: [],
    prefQuestionIndex: 0,
    recoCache: new Map(),   // malId -> [recommendations]
};

// ============================================================
// RATE LIMITER
// ============================================================

const limiter = {
    queue: [], busy: false, lastCall: 0, delay: 400,
    async run(fn) {
        return new Promise((resolve, reject) => {
            this.queue.push({ fn, resolve, reject });
            this._process();
        });
    },
    async _process() {
        if (this.busy || !this.queue.length) return;
        this.busy = true;
        const { fn, resolve, reject } = this.queue.shift();
        const wait = Math.max(0, this.delay - (Date.now() - this.lastCall));
        await sleep(wait);
        this.lastCall = Date.now();
        try { resolve(await fn()); } catch (e) { reject(e); }
        this.busy = false;
        this._process();
    }
};

async function api(endpoint) {
    return limiter.run(async () => {
        const res = await fetch(`${JIKAN}${endpoint}`);
        if (res.status === 429) {
            await sleep(1500);
            const r2 = await fetch(`${JIKAN}${endpoint}`);
            if (!r2.ok) throw new Error(`API ${r2.status}`);
            return r2.json();
        }
        if (!res.ok) throw new Error(`API ${res.status}`);
        return res.json();
    });
}

// ============================================================
// PROFILE / STORAGE
// ============================================================

function loadProfile() {
    try {
        const d = localStorage.getItem(STORAGE_KEY);
        return d ? JSON.parse(d) : null;
    } catch { return null; }
}

function saveProfile(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function createProfile(username) {
    const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    return {
        username,
        color,
        createdAt: Date.now(),
        lastVisit: Date.now(),
        sessions: [],       // Array of { date, personality, likedAnimes, recommendations }
        allLikedIds: [],    // All-time liked anime IDs
    };
}

// ============================================================
// SCREEN ROUTER
// ============================================================

function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const screen = document.getElementById(`screen-${id}`);
    screen.classList.add('active');
    // Re-trigger animation
    screen.style.animation = 'none';
    screen.offsetHeight; // reflow
    screen.style.animation = '';
    window.scrollTo(0, 0);
}

// ============================================================
// TOAST
// ============================================================

function toast(text, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = text;
    document.getElementById('toast-container').appendChild(el);
    setTimeout(() => el.remove(), 3000);
}

// ============================================================
// WELCOME SCREEN
// ============================================================

function initWelcome() {
    const profile = loadProfile();
    const newDiv = document.getElementById('welcome-new');
    const backDiv = document.getElementById('welcome-back');

    if (profile) {
        state.profile = profile;
        profile.lastVisit = Date.now();
        saveProfile(profile);

        newDiv.classList.add('hidden');
        backDiv.classList.remove('hidden');

        const avatar = document.getElementById('wb-avatar');
        avatar.style.background = profile.color;
        avatar.textContent = profile.username.charAt(0).toUpperCase();
        document.getElementById('wb-name').textContent = profile.username;
    } else {
        newDiv.classList.remove('hidden');
        backDiv.classList.add('hidden');
    }
}

// Username input
document.getElementById('username-input').addEventListener('input', (e) => {
    document.getElementById('start-btn').disabled = e.target.value.trim().length < 1;
});
document.getElementById('username-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.value.trim()) startNewSession(e.target.value.trim());
});

document.getElementById('start-btn').addEventListener('click', () => {
    const name = document.getElementById('username-input').value.trim();
    if (name) startNewSession(name);
});

document.getElementById('new-session-btn').addEventListener('click', () => {
    resetGameState();
    showScreen('genres');
    initGenreSelection();
});

document.getElementById('profile-btn').addEventListener('click', () => {
    showScreen('profile');
    renderProfile();
});

function startNewSession(username) {
    if (!state.profile) {
        state.profile = createProfile(username);
        saveProfile(state.profile);
    }
    resetGameState();
    showScreen('genres');
    initGenreSelection();
}

function resetGameState() {
    state.selectedGenres = [];
    state.round = 0;
    state.pickedAnimes = [];
    state.skippedRounds = 0;
    state.preferences = {};
    state.genreScores = {};
    state.animePools = {};
    state.seenIds = new Set();
    state.recommendations = [];
    state.prefQuestionIndex = 0;
    state.recoCache = new Map();
}

// ============================================================
// GENRE SELECTION SCREEN
// ============================================================

function initGenreSelection() {
    const grid = document.getElementById('genre-grid');
    grid.innerHTML = GENRE_CATEGORIES.map(cat => `
        <div class="genre-card" data-cat="${cat.id}">
            <span class="genre-icon">${cat.icon}</span>
            <div class="genre-name">${cat.name}</div>
            <div class="genre-desc">${cat.desc}</div>
        </div>
    `).join('');

    document.getElementById('genres-go-btn').disabled = true;
    state.selectedGenres = [];
}

document.getElementById('genre-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.genre-card');
    if (!card) return;

    const catId = card.dataset.cat;
    const cat = GENRE_CATEGORIES.find(c => c.id === catId);
    const idx = state.selectedGenres.findIndex(c => c.id === catId);

    if (idx >= 0) {
        state.selectedGenres.splice(idx, 1);
        card.classList.remove('selected');
    } else if (state.selectedGenres.length < 3) {
        state.selectedGenres.push(cat);
        card.classList.add('selected');
    }

    document.getElementById('genres-go-btn').disabled = state.selectedGenres.length === 0;
});

document.getElementById('genres-go-btn').addEventListener('click', async () => {
    if (state.selectedGenres.length === 0) return;

    // Initialize genre scores from selection
    for (const cat of state.selectedGenres) {
        for (const gId of cat.genreIds) {
            state.genreScores[gId] = (state.genreScores[gId] || 0) + 3;
        }
    }

    showScreen('game');
    await startGame();
});

// ============================================================
// GAME ENGINE
// ============================================================

async function startGame() {
    state.round = 0;
    state.prefQuestionIndex = 0;
    updateProgressDots();
    await playRound();
}

function updateProgressDots() {
    const dots = document.getElementById('progress-dots');
    dots.innerHTML = Array.from({ length: TOTAL_ROUNDS }, (_, i) => {
        const cls = i < state.round ? 'dot done' : i === state.round ? 'dot active' : 'dot';
        return `<span class="${cls}"></span>`;
    }).join('');
    document.getElementById('round-num').textContent = state.round + 1;

    const btn = document.getElementById('see-results-btn');
    btn.disabled = state.pickedAnimes.length < 2;
}

async function playRound() {
    if (state.round >= TOTAL_ROUNDS) {
        await showResults();
        return;
    }

    updateProgressDots();

    const roundType = ROUND_TYPES[state.round] || 'pick';

    if (roundType === 'pref') {
        renderPreferenceRound();
    } else {
        await renderAnimeRound();
    }
}

// --- Preference Round ---

function renderPreferenceRound() {
    const qIdx = state.prefQuestionIndex;
    if (qIdx >= PREFERENCE_QUESTIONS.length) {
        // No more preference questions, do an anime round instead
        renderAnimeRound();
        return;
    }

    const q = PREFERENCE_QUESTIONS[qIdx];
    const content = document.getElementById('game-content');
    const actions = document.getElementById('game-actions');

    content.innerHTML = `
        <div class="round-question">${q.question}</div>
        <div class="pref-choices">
            ${q.options.map((opt, i) => `
                <div class="pref-card" data-idx="${i}">
                    <span class="pref-icon">${opt.icon}</span>
                    <div class="pref-label">${opt.label}</div>
                    <div class="pref-desc">${opt.desc}</div>
                </div>
            `).join('')}
        </div>
    `;

    actions.innerHTML = `<button class="btn btn-ghost btn-sm" id="skip-pref-btn">Pas de pr\u00e9f\u00e9rence</button>`;

    // Handlers
    content.querySelectorAll('.pref-card').forEach(card => {
        card.addEventListener('click', () => {
            const opt = q.options[parseInt(card.dataset.idx)];
            state.preferences[opt.key] = opt.value;
            card.classList.add('picked');

            toast(`Pr\u00e9f\u00e9rence not\u00e9e !`, 'success');
            state.prefQuestionIndex++;
            state.round++;
            setTimeout(() => playRound(), 600);
        });
    });

    document.getElementById('skip-pref-btn').addEventListener('click', () => {
        state.prefQuestionIndex++;
        state.round++;
        playRound();
    });
}

// --- Anime Pick Round ---

async function renderAnimeRound() {
    const content = document.getElementById('game-content');
    const actions = document.getElementById('game-actions');

    // Show loading
    content.innerHTML = `<div class="game-loading"><div class="spinner"></div><p>Recherche d'animes...</p></div>`;
    actions.innerHTML = '';

    try {
        const animes = await getAnimesForRound();

        if (animes.length === 0) {
            content.innerHTML = `<div class="game-loading"><p>Aucun anime trouv\u00e9, passage au suivant...</p></div>`;
            state.round++;
            setTimeout(() => playRound(), 800);
            return;
        }

        const questions = [
            'Lequel te tente le plus ?',
            'Et parmi ceux-l\u00e0 ?',
            'Ton instinct te dit...',
            'Lequel t\'attire ?',
            'Un pr\u00e9f\u00e9r\u00e9 ?',
        ];
        const question = questions[Math.min(state.round, questions.length - 1)];

        content.innerHTML = `
            <div class="round-question">${question}</div>
            <div class="game-cards">
                ${animes.map(a => `
                    <div class="game-card" data-id="${a.mal_id}">
                        <img class="game-card-img"
                             src="${a.images?.jpg?.image_url || ''}"
                             alt="${esc(a.title)}" loading="lazy">
                        <div class="game-card-body">
                            <div class="game-card-title">${esc(a.title)}</div>
                            <div class="game-card-meta">
                                ${a.score ? `<span class="star">\u2605</span> ${a.score}` : ''}
                                ${a.score && a.genres?.length ? ' \u00b7 ' : ''}
                                ${(a.genres || []).slice(0, 2).map(g => g.name).join(', ')}
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;

        actions.innerHTML = `
            <button class="btn btn-ghost btn-sm" id="none-seen-btn">Aucun vu</button>
            <button class="btn btn-ghost btn-sm" id="none-like-btn">Aucun ne me parle</button>
        `;

        // Card click handlers
        content.querySelectorAll('.game-card').forEach(card => {
            card.addEventListener('click', () => onAnimePicked(card, animes));
        });

        document.getElementById('none-seen-btn').addEventListener('click', () => {
            state.round++;
            playRound();
        });

        document.getElementById('none-like-btn').addEventListener('click', () => {
            // Penalize shown genres slightly
            for (const a of animes) {
                for (const g of (a.genres || [])) {
                    state.genreScores[g.mal_id] = (state.genreScores[g.mal_id] || 0) - 0.5;
                }
            }
            state.skippedRounds++;
            state.round++;
            playRound();
        });

    } catch (err) {
        console.error('Round error:', err);
        content.innerHTML = `<div class="game-loading"><p>Erreur r\u00e9seau. Passage au round suivant...</p></div>`;
        state.round++;
        setTimeout(() => playRound(), 1000);
    }
}

function onAnimePicked(card, animes) {
    const id = parseInt(card.dataset.id);
    const anime = animes.find(a => a.mal_id === id);
    if (!anime) return;

    // Visual feedback
    card.classList.add('picked');
    card.closest('.game-cards').querySelectorAll('.game-card').forEach(c => {
        if (c !== card) c.classList.add('faded');
    });

    // Update state
    state.pickedAnimes.push(anime);
    state.animeCache.set(anime.mal_id, anime);

    // Boost genre scores
    for (const g of (anime.genres || [])) {
        state.genreScores[g.mal_id] = (state.genreScores[g.mal_id] || 0) + 2;
    }
    for (const t of (anime.themes || [])) {
        state.genreScores[t.mal_id] = (state.genreScores[t.mal_id] || 0) + 1;
    }

    // Prefetch recommendations in background
    prefetchRecos(anime.mal_id);

    const genreNames = (anime.genres || []).slice(0, 2).map(g => g.name).join(', ');
    if (genreNames) toast(`${genreNames} d\u00e9tect\u00e9 !`, 'success');

    state.round++;
    setTimeout(() => playRound(), 700);
}

// --- Anime Pool Fetching ---

async function getAnimesForRound() {
    const roundIndex = ROUND_TYPES.slice(0, state.round + 1).filter(t => t === 'pick').length - 1;

    // Get genre IDs to query based on round phase
    let genreIds;

    if (roundIndex <= 1) {
        // Early rounds: use selected genre categories
        const cat = state.selectedGenres[roundIndex % state.selectedGenres.length];
        genreIds = cat.genreIds;
    } else if (roundIndex === 3) {
        // Wildcard: use adjacent genres
        genreIds = getWildcardGenres();
    } else {
        // Refined: use top scoring genres
        genreIds = getTopGenres(2);
    }

    // Build genre query
    const gStr = genreIds.join(',');
    const poolKey = gStr + '_' + roundIndex;

    if (!state.animePools[poolKey]) {
        // Build query params based on preferences
        let params = `genres=${gStr}&order_by=score&sort=desc&limit=25&sfw=true`;

        if (state.preferences.era === 'modern') {
            params += '&start_date=2015-01-01';
        } else if (state.preferences.era === 'classic') {
            params += '&end_date=2014-12-31';
        }

        try {
            const page = Math.floor(Math.random() * 3) + 1;
            const data = await api(`/anime?${params}&page=${page}`);
            state.animePools[poolKey] = (data.data || []).filter(a => isValidAnime(a));
        } catch {
            // Fallback to popular
            try {
                const data = await api(`/top/anime?filter=bypopularity&limit=25&sfw=true`);
                state.animePools[poolKey] = (data.data || []).filter(a => isValidAnime(a));
            } catch {
                state.animePools[poolKey] = [];
            }
        }
    }

    const pool = state.animePools[poolKey];

    // Pick 5 unseen animes
    const unseen = pool.filter(a => !state.seenIds.has(a.mal_id));
    const picks = shuffleArray(unseen).slice(0, 5);

    // Filter by length preference if set
    const filtered = picks.filter(a => {
        if (state.preferences.length === 'short' && a.episodes > 30) return false;
        if (state.preferences.length === 'long' && a.episodes && a.episodes < 40) return false;
        return true;
    });

    const result = filtered.length >= 3 ? filtered.slice(0, 5) : picks.slice(0, 5);

    // Mark as seen
    for (const a of result) {
        state.seenIds.add(a.mal_id);
        state.animeCache.set(a.mal_id, a);
    }

    return result;
}

function getTopGenres(n) {
    const sorted = Object.entries(state.genreScores)
        .sort(([,a], [,b]) => b - a)
        .slice(0, n)
        .map(([id]) => parseInt(id));
    return sorted.length ? sorted : state.selectedGenres[0]?.genreIds || [1];
}

function getWildcardGenres() {
    const topGenre = getTopGenres(1)[0];
    const adjacent = ADJACENT_GENRES[topGenre] || [1, 10, 24];
    // Pick a random adjacent genre
    return [adjacent[Math.floor(Math.random() * adjacent.length)]];
}

// Prefetch recommendations for a liked anime
async function prefetchRecos(malId) {
    if (state.recoCache.has(malId)) return;
    try {
        const data = await api(`/anime/${malId}/recommendations`);
        state.recoCache.set(malId, data.data || []);
    } catch {
        state.recoCache.set(malId, []);
    }
}

// ============================================================
// SEE RESULTS BUTTON
// ============================================================

document.getElementById('see-results-btn').addEventListener('click', () => {
    showResults();
});

// ============================================================
// RECOMMENDATION ENGINE & RESULTS
// ============================================================

async function showResults() {
    showScreen('results');
    const revealEl = document.getElementById('personality-reveal');
    const tasteEl = document.getElementById('taste-profile');
    const gridEl = document.getElementById('results-grid');

    revealEl.innerHTML = `<div class="game-loading"><div class="spinner"></div><p>Analyse de ton profil...</p></div>`;
    tasteEl.innerHTML = '';
    gridEl.innerHTML = '';

    // Fetch remaining recommendations
    const fetchPromises = state.pickedAnimes
        .filter(a => !state.recoCache.has(a.mal_id))
        .map(a => prefetchRecos(a.mal_id));
    await Promise.all(fetchPromises);

    // Aggregate recommendations
    const allRecos = new Map(); // malId -> { anime, votes, sourceCount }
    const pickedIds = new Set(state.pickedAnimes.map(a => a.mal_id));

    for (const anime of state.pickedAnimes) {
        const recos = state.recoCache.get(anime.mal_id) || [];
        for (const r of recos) {
            const entry = r.entry;
            if (!entry || pickedIds.has(entry.mal_id) || state.seenIds.has(entry.mal_id)) continue;
            if (allRecos.has(entry.mal_id)) {
                const ex = allRecos.get(entry.mal_id);
                ex.votes += r.votes || 1;
                ex.sourceCount++;
            } else {
                allRecos.set(entry.mal_id, { anime: entry, votes: r.votes || 1, sourceCount: 1 });
            }
        }
    }

    // Get top candidates and fetch details
    let candidates = Array.from(allRecos.values())
        .sort((a, b) => (b.sourceCount * 10 + b.votes) - (a.sourceCount * 10 + a.votes))
        .slice(0, 25);

    const detailPromises = candidates.map(async (c) => {
        if (state.animeCache.has(c.anime.mal_id)) return state.animeCache.get(c.anime.mal_id);
        try {
            const data = await api(`/anime/${c.anime.mal_id}`);
            if (data.data) { state.animeCache.set(c.anime.mal_id, data.data); return data.data; }
        } catch {}
        return null;
    });

    const details = await Promise.all(detailPromises);

    // Score each recommendation
    const scored = [];
    const totalPicked = state.pickedAnimes.length;

    for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const detail = details[i];
        if (!detail) continue;

        // Apply preference filters
        if (state.preferences.length === 'short' && detail.episodes > 30) continue;
        if (state.preferences.length === 'long' && detail.episodes && detail.episodes < 40) continue;
        if (state.preferences.era === 'modern') {
            const year = detail.year || detail.aired?.prop?.from?.year;
            if (year && year < 2015) continue;
        }
        if (state.preferences.era === 'classic') {
            const year = detail.year || detail.aired?.prop?.from?.year;
            if (year && year >= 2015) continue;
        }

        let score = 0;

        // Source overlap (40%)
        score += (c.sourceCount / totalPicked) * 100 * 0.40;

        // Community votes (15%)
        const maxVotes = Math.max(...candidates.map(x => x.votes), 1);
        score += (c.votes / maxVotes) * 100 * 0.15;

        // Genre match with user scores (35%)
        let genreMatch = 0;
        for (const g of (detail.genres || [])) {
            genreMatch += (state.genreScores[g.mal_id] || 0);
        }
        for (const t of (detail.themes || [])) {
            genreMatch += (state.genreScores[t.mal_id] || 0) * 0.5;
        }
        const maxPossibleGenre = Math.max(...Object.values(state.genreScores), 1) * 3;
        score += Math.min((genreMatch / maxPossibleGenre) * 100, 100) * 0.35;

        // MAL score (10%)
        score += (detail.score ? (detail.score / 10) * 100 : 50) * 0.10;

        // Mood bonus
        if (state.preferences.mood === 'dark') {
            const darkGenres = [7, 8, 14, 37, 41];
            if ((detail.genres || []).some(g => darkGenres.includes(g.mal_id))) score += 5;
        }
        if (state.preferences.mood === 'light') {
            const lightGenres = [4, 22, 36];
            if ((detail.genres || []).some(g => lightGenres.includes(g.mal_id))) score += 5;
        }

        score = Math.min(Math.round(score), 99);
        score = Math.max(score, 8);

        scored.push({ anime: detail, score, sourceCount: c.sourceCount });
    }

    scored.sort((a, b) => b.score - a.score);
    state.recommendations = scored.slice(0, 20);

    // Render personality
    renderPersonality(revealEl);
    renderTasteProfile(tasteEl);
    renderRecommendations(gridEl);
}

function renderPersonality(el) {
    const personality = computePersonality();
    el.innerHTML = `
        <div class="personality-icon">${personality.icon}</div>
        <div class="personality-name">${personality.name}</div>
        <div class="personality-desc">${personality.desc}</div>
    `;
}

function computePersonality() {
    let best = PERSONALITIES[0];
    let bestScore = -Infinity;

    for (const p of PERSONALITIES) {
        let score = 0;
        for (const gId of p.genres) {
            score += state.genreScores[gId] || 0;
        }
        if (score > bestScore) {
            bestScore = score;
            best = p;
        }
    }
    return best;
}

function renderTasteProfile(el) {
    const cats = GENRE_CATEGORIES.map(cat => {
        let score = 0;
        for (const gId of cat.genreIds) {
            score += state.genreScores[gId] || 0;
        }
        return { ...cat, score };
    });

    const maxScore = Math.max(...cats.map(c => c.score), 1);

    el.innerHTML = cats.map(cat => {
        const pct = Math.round((Math.max(cat.score, 0) / maxScore) * 100);
        return `
            <div class="taste-row">
                <span class="taste-label">${cat.icon} ${cat.name.split('/')[0].trim()}</span>
                <div class="taste-bar-bg">
                    <div class="taste-bar-fill" style="width:${pct}%;background:${getBarColor(cat.id)}"></div>
                </div>
                <span class="taste-value">${pct}%</span>
            </div>
        `;
    }).join('');
}

function getBarColor(catId) {
    const colors = {
        action: '#dc2626', romance: '#ec4899', mystery: '#7c3aed', scifi: '#0891b2',
        comedy: '#eab308', drama: '#059669', fantasy: '#6366f1', horror: '#44403c',
    };
    return colors[catId] || '#e94560';
}

function renderRecommendations(el) {
    if (state.recommendations.length === 0) {
        el.innerHTML = '<p style="text-align:center;color:var(--text3);grid-column:1/-1;">Pas assez de donn\u00e9es. Essaie de s\u00e9lectionner plus d\'animes !</p>';
        return;
    }

    el.innerHTML = state.recommendations.map(({ anime, score }) => {
        const cls = score >= 70 ? 'high' : score >= 40 ? 'mid' : 'low';
        const genres = (anime.genres || []).slice(0, 3);
        const malScore = anime.score ? `\u2605 ${anime.score}` : '';

        return `
            <div class="reco-card" data-id="${anime.mal_id}">
                <div class="reco-card-img-wrap">
                    <img src="${anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || ''}"
                         alt="${esc(anime.title)}" loading="lazy">
                    <span class="compat-badge ${cls}">${score}%</span>
                    ${malScore ? `<span class="mal-badge">${malScore}</span>` : ''}
                </div>
                <div class="reco-card-body">
                    <div class="reco-card-title">${esc(anime.title)}</div>
                    <div class="reco-card-genres">
                        ${genres.map(g => `<span class="genre-tag">${esc(g.name)}</span>`).join('')}
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

// Reco card click -> modal
document.getElementById('results-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.reco-card');
    if (!card) return;
    const id = parseInt(card.dataset.id);
    const r = state.recommendations.find(x => x.anime.mal_id === id);
    if (r) openModal(r.anime, r.score);
});

// ============================================================
// RESULTS ACTIONS
// ============================================================

document.getElementById('restart-btn').addEventListener('click', () => {
    resetGameState();
    showScreen('genres');
    initGenreSelection();
});

document.getElementById('save-btn').addEventListener('click', () => {
    if (!state.profile) return;

    const session = {
        date: Date.now(),
        personality: computePersonality().name,
        likedAnimes: state.pickedAnimes.map(a => ({
            mal_id: a.mal_id, title: a.title,
            image: a.images?.jpg?.small_image_url || '',
        })),
        recommendations: state.recommendations.slice(0, 10).map(r => ({
            mal_id: r.anime.mal_id, title: r.anime.title,
            image: r.anime.images?.jpg?.small_image_url || '',
            score: r.score,
        })),
    };

    state.profile.sessions.unshift(session);
    if (state.profile.sessions.length > 10) state.profile.sessions.length = 10;

    // Track all-time liked
    for (const a of state.pickedAnimes) {
        if (!state.profile.allLikedIds.includes(a.mal_id)) {
            state.profile.allLikedIds.push(a.mal_id);
        }
    }

    saveProfile(state.profile);
    toast('Sauvegard\u00e9 !', 'success');
});

// ============================================================
// PROFILE SCREEN
// ============================================================

function renderProfile() {
    const p = state.profile;
    if (!p) return;

    document.getElementById('profile-header').innerHTML = `
        <div class="profile-avatar" style="background:${p.color}">
            ${p.username.charAt(0).toUpperCase()}
        </div>
        <div class="profile-name">${esc(p.username)}</div>
        <div class="profile-date">Membre depuis le ${new Date(p.createdAt).toLocaleDateString('fr-FR')}</div>
    `;

    // Last personality
    const lastSession = p.sessions[0];
    document.getElementById('profile-personality').innerHTML = lastSession
        ? `<h3>Derni\u00e8re personnalit\u00e9</h3><p style="color:var(--text2)">${lastSession.personality}</p>`
        : `<h3>Aucune session encore</h3><p style="color:var(--text3)">Lance une session pour d\u00e9couvrir ta personnalit\u00e9 anime !</p>`;

    // Liked animes across sessions
    const allLiked = p.sessions.flatMap(s => s.likedAnimes);
    const uniqueLiked = [...new Map(allLiked.map(a => [a.mal_id, a])).values()];
    document.getElementById('profile-liked').innerHTML = uniqueLiked.length
        ? `<h3>Animes aim\u00e9s (${uniqueLiked.length})</h3>
           <div class="profile-anime-list">
               ${uniqueLiked.map(a => `
                   <div class="profile-anime-chip">
                       <img src="${a.image}" alt="${esc(a.title)}">
                       <span>${esc(a.title)}</span>
                   </div>
               `).join('')}
           </div>`
        : '';

    // Saved recommendations
    const allRecos = p.sessions.flatMap(s => s.recommendations || []);
    const uniqueRecos = [...new Map(allRecos.map(a => [a.mal_id, a])).values()].slice(0, 15);
    document.getElementById('profile-saved').innerHTML = uniqueRecos.length
        ? `<h3>Recommandations sauvegard\u00e9es</h3>
           <div class="profile-anime-list">
               ${uniqueRecos.map(a => `
                   <div class="profile-anime-chip">
                       <img src="${a.image}" alt="${esc(a.title)}">
                       <span>${esc(a.title)} (${a.score}%)</span>
                   </div>
               `).join('')}
           </div>`
        : '';
}

document.getElementById('back-home-btn').addEventListener('click', () => {
    showScreen('welcome');
    initWelcome();
});

document.getElementById('clear-data-btn').addEventListener('click', () => {
    if (confirm('Supprimer toutes tes donn\u00e9es ? Cette action est irr\u00e9versible.')) {
        localStorage.removeItem(STORAGE_KEY);
        state.profile = null;
        showScreen('welcome');
        initWelcome();
        toast('Donn\u00e9es supprim\u00e9es', 'info');
    }
});

// ============================================================
// ANIME MODAL
// ============================================================

function openModal(anime, compatScore) {
    document.getElementById('modal-img').src = anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || '';
    document.getElementById('modal-img').alt = anime.title;
    document.getElementById('modal-title').textContent = anime.title;
    document.getElementById('modal-score').textContent = anime.score ? `\u2605 ${anime.score}` : 'N/A';
    document.getElementById('modal-type').textContent = anime.type || '';
    document.getElementById('modal-episodes').textContent = anime.episodes ? `${anime.episodes} \u00e9p.` : '';
    document.getElementById('modal-status').textContent = anime.status || '';
    document.getElementById('modal-genres').innerHTML = (anime.genres || []).concat(anime.themes || [])
        .map(g => `<span class="genre-tag">${esc(g.name)}</span>`).join('');
    document.getElementById('modal-synopsis').textContent = anime.synopsis || 'Synopsis non disponible.';

    const compatEl = document.getElementById('modal-compat');
    if (compatScore !== undefined) {
        compatEl.classList.remove('hidden');
        document.getElementById('modal-compat-fill').style.width = `${compatScore}%`;
        document.getElementById('modal-compat-text').textContent = `${compatScore}% compatible`;
    } else {
        compatEl.classList.add('hidden');
    }

    document.getElementById('anime-modal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
}

function closeModal() {
    document.getElementById('anime-modal').classList.add('hidden');
    document.body.style.overflow = '';
}

document.getElementById('modal-close').addEventListener('click', closeModal);
document.querySelector('.modal-overlay').addEventListener('click', closeModal);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

// ============================================================
// UTILITIES
// ============================================================

function esc(text) {
    const d = document.createElement('div');
    d.textContent = text || '';
    return d.innerHTML;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function isValidAnime(anime) {
    return anime && anime.mal_id && anime.images?.jpg?.image_url && anime.title && anime.rating !== 'Rx - Hentai';
}

// ============================================================
// INIT
// ============================================================

initWelcome();
