// ============================================================
// AnimeMatch - Akinator-style Anime Recommendation Engine
// ============================================================

(function() {
'use strict';

var JIKAN = 'https://api.jikan.moe/v4';
var STORAGE_KEY = 'animematch_profile';
var TOTAL_ROUNDS = 8;

// ============================================================
// CONFIGURATION
// ============================================================

var GENRE_CATEGORIES = [
    { id: 'action',  name: 'Action / Aventure', icon: '🔥', desc: 'Combats, adrénaline', genreIds: [1, 2] },
    { id: 'romance', name: 'Romance',           icon: '💖', desc: 'Amour, émotions',      genreIds: [22] },
    { id: 'mystery', name: 'Mystère / Thriller', icon: '🔮', desc: 'Suspense, intrigues', genreIds: [7, 41] },
    { id: 'scifi',   name: 'Science-Fiction',    icon: '🚀', desc: 'Futur, technologie',   genreIds: [24] },
    { id: 'comedy',  name: 'Comédie',            icon: '😄', desc: 'Rire, bonne humeur',  genreIds: [4] },
    { id: 'drama',   name: 'Drame / Vie',       icon: '🌸', desc: 'Profondeur, réflexion', genreIds: [8, 36] },
    { id: 'fantasy', name: 'Fantaisie',          icon: '✨', desc: 'Magie, mondes épiques', genreIds: [10] },
    { id: 'horror',  name: 'Horreur / Dark',     icon: '🌙', desc: 'Frissons, surnaturel', genreIds: [14, 37] },
];

var PREFERENCE_QUESTIONS = [
    {
        question: 'Tu préfères les animes...',
        options: [
            { icon: '⚡', label: 'Courts et intenses', desc: '12-26 épisodes', key: 'length', value: 'short' },
            { icon: '🌊', label: 'Longs et immersifs', desc: '50+ épisodes', key: 'length', value: 'long' },
        ]
    },
    {
        question: 'Côté ambiance...',
        options: [
            { icon: '☀️', label: 'Léger et fun', desc: 'Bonne humeur', key: 'mood', value: 'light' },
            { icon: '🌑', label: 'Sombre et profond', desc: 'Intense', key: 'mood', value: 'dark' },
        ]
    },
    {
        question: 'Ton époque préférée...',
        options: [
            { icon: '🆕', label: 'Récents (2015+)', desc: 'Animation moderne', key: 'era', value: 'modern' },
            { icon: '🎬', label: 'Classiques', desc: 'Les légendes', key: 'era', value: 'classic' },
        ]
    },
];

var PERSONALITIES = [
    { name: "Stratège de l'Ombre",    icon: '🧠', desc: 'Les intrigues complexes et retournements de situation te font vibrer.', genres: [7, 41] },
    { name: "Guerrier Épique",        icon: '⚔️', desc: "L'action et les combats font battre ton coeur plus vite.", genres: [1, 2] },
    { name: "Âme Romantique",         icon: '💖', desc: "Les belles histoires d'amour te transportent.", genres: [22] },
    { name: "Rêveur Cosmique",        icon: '🚀', desc: 'La science-fiction et les mondes futuristes te fascinent.', genres: [24] },
    { name: 'Explorateur Fantastique', icon: '✨', desc: 'Les mondes magiques et aventures épiques sont ton terrain de jeu.', genres: [10] },
    { name: 'Philosophe Tranquille',   icon: '🌸', desc: "Les histoires de vie et réflexions profondes t'apaisent.", genres: [36, 8] },
    { name: "Humoriste Décalé",        icon: '😂', desc: 'Le rire est ton meilleur anime-dicament.', genres: [4] },
    { name: 'Chasseur de Frissons',    icon: '👻', desc: "L'horreur et le surnaturel t'attirent irrémédiablement.", genres: [14, 37] },
];

var ADJACENT_GENRES = {
    1: [2,37,24], 2: [1,10,24], 4: [36,8,22], 7: [41,24,37], 8: [36,22,7],
    10: [2,1,37], 14: [37,41,7], 22: [8,4,36], 24: [10,1,7], 36: [8,22,4],
    37: [14,10,1], 41: [7,14,8],
};

var AVATAR_COLORS = ['#e94560','#7c3aed','#0891b2','#059669','#eab308','#ec4899','#6366f1','#dc2626'];

var ROUND_TYPES = ['pick','pick','pref','pick','pick','pref','pick','pref'];

// ============================================================
// STATE
// ============================================================

var state = {
    profile: null,
    selectedGenres: [],
    round: 0,
    pickedAnimes: [],
    skippedRounds: 0,
    preferences: {},
    genreScores: {},
    animePools: {},
    seenIds: new Set(),
    animeCache: new Map(),
    recommendations: [],
    prefQuestionIndex: 0,
    recoCache: new Map(),
};

// ============================================================
// RATE LIMITER
// ============================================================

var limiter = {
    queue: [], busy: false, lastCall: 0, delay: 400,
    run: function(fn) {
        var self = this;
        return new Promise(function(resolve, reject) {
            self.queue.push({ fn: fn, resolve: resolve, reject: reject });
            self._process();
        });
    },
    _process: function() {
        var self = this;
        if (self.busy || !self.queue.length) return;
        self.busy = true;
        var item = self.queue.shift();
        var wait = Math.max(0, self.delay - (Date.now() - self.lastCall));
        sleep(wait).then(function() {
            self.lastCall = Date.now();
            return item.fn();
        }).then(function(result) {
            item.resolve(result);
        }).catch(function(err) {
            item.reject(err);
        }).finally(function() {
            self.busy = false;
            self._process();
        });
    }
};

function api(endpoint) {
    return limiter.run(function() {
        return fetch(JIKAN + endpoint).then(function(res) {
            if (res.status === 429) {
                return sleep(1500).then(function() {
                    return fetch(JIKAN + endpoint);
                }).then(function(r2) {
                    if (!r2.ok) throw new Error('API ' + r2.status);
                    return r2.json();
                });
            }
            if (!res.ok) throw new Error('API ' + res.status);
            return res.json();
        });
    });
}

// ============================================================
// PROFILE / STORAGE
// ============================================================

function loadProfile() {
    try {
        var d = localStorage.getItem(STORAGE_KEY);
        return d ? JSON.parse(d) : null;
    } catch(e) { return null; }
}

function saveProfile(data) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch(e) {}
}

function createProfile(username) {
    var color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    return {
        username: username,
        color: color,
        createdAt: Date.now(),
        lastVisit: Date.now(),
        sessions: [],
        allLikedIds: [],
    };
}

// ============================================================
// SCREEN ROUTER
// ============================================================

function showScreen(id) {
    console.log('[AnimeMatch] showScreen:', id);
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) {
        screens[i].classList.remove('active');
    }
    var screen = document.getElementById('screen-' + id);
    if (screen) {
        screen.classList.add('active');
        // Re-trigger animation
        screen.style.animation = 'none';
        void screen.offsetHeight;
        screen.style.animation = '';
    }
    window.scrollTo(0, 0);
}

// ============================================================
// TOAST
// ============================================================

function toast(text, type) {
    type = type || 'info';
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = text;
    document.getElementById('toast-container').appendChild(el);
    setTimeout(function() { el.remove(); }, 3000);
}

// ============================================================
// WELCOME SCREEN
// ============================================================

function initWelcome() {
    showScreen('welcome');
    var profile = loadProfile();
    var newDiv = document.getElementById('welcome-new');
    var backDiv = document.getElementById('welcome-back');

    if (profile) {
        state.profile = profile;
        profile.lastVisit = Date.now();
        saveProfile(profile);

        newDiv.classList.add('hidden');
        backDiv.classList.remove('hidden');

        var avatar = document.getElementById('wb-avatar');
        avatar.style.background = profile.color;
        avatar.textContent = profile.username.charAt(0).toUpperCase();
        document.getElementById('wb-name').textContent = profile.username;
    } else {
        newDiv.classList.remove('hidden');
        backDiv.classList.add('hidden');
    }
}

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
    var grid = document.getElementById('genre-grid');
    grid.innerHTML = GENRE_CATEGORIES.map(function(cat) {
        return '<div class="genre-card" data-cat="' + cat.id + '">' +
            '<span class="genre-icon">' + cat.icon + '</span>' +
            '<div class="genre-name">' + cat.name + '</div>' +
            '<div class="genre-desc">' + cat.desc + '</div>' +
        '</div>';
    }).join('');

    document.getElementById('genres-go-btn').disabled = true;
    state.selectedGenres = [];
}

function onGenreCardClick(e) {
    var card = e.target.closest('.genre-card');
    if (!card) return;

    var catId = card.getAttribute('data-cat');
    var cat = GENRE_CATEGORIES.find(function(c) { return c.id === catId; });
    var idx = state.selectedGenres.findIndex(function(c) { return c.id === catId; });

    if (idx >= 0) {
        state.selectedGenres.splice(idx, 1);
        card.classList.remove('selected');
    } else if (state.selectedGenres.length < 3) {
        state.selectedGenres.push(cat);
        card.classList.add('selected');
    }

    document.getElementById('genres-go-btn').disabled = state.selectedGenres.length === 0;
}

function onGenresGoClick() {
    if (state.selectedGenres.length === 0) return;

    for (var i = 0; i < state.selectedGenres.length; i++) {
        var cat = state.selectedGenres[i];
        for (var j = 0; j < cat.genreIds.length; j++) {
            var gId = cat.genreIds[j];
            state.genreScores[gId] = (state.genreScores[gId] || 0) + 3;
        }
    }

    showScreen('game');
    startGame();
}

// ============================================================
// GAME ENGINE
// ============================================================

function startGame() {
    state.round = 0;
    state.prefQuestionIndex = 0;
    updateProgressDots();
    playRound();
}

function updateProgressDots() {
    var dots = document.getElementById('progress-dots');
    var html = '';
    for (var i = 0; i < TOTAL_ROUNDS; i++) {
        var cls = i < state.round ? 'dot done' : i === state.round ? 'dot active' : 'dot';
        html += '<span class="' + cls + '"></span>';
    }
    dots.innerHTML = html;
    document.getElementById('round-num').textContent = state.round + 1;
    document.getElementById('see-results-btn').disabled = state.pickedAnimes.length < 2;
}

function playRound() {
    if (state.round >= TOTAL_ROUNDS) {
        showResults();
        return;
    }

    updateProgressDots();

    var roundType = ROUND_TYPES[state.round] || 'pick';

    if (roundType === 'pref') {
        renderPreferenceRound();
    } else {
        renderAnimeRound();
    }
}

// --- Preference Round ---

function renderPreferenceRound() {
    var qIdx = state.prefQuestionIndex;
    if (qIdx >= PREFERENCE_QUESTIONS.length) {
        renderAnimeRound();
        return;
    }

    var q = PREFERENCE_QUESTIONS[qIdx];
    var content = document.getElementById('game-content');
    var actions = document.getElementById('game-actions');

    var optsHtml = q.options.map(function(opt, i) {
        return '<div class="pref-card" data-idx="' + i + '">' +
            '<span class="pref-icon">' + opt.icon + '</span>' +
            '<div class="pref-label">' + opt.label + '</div>' +
            '<div class="pref-desc">' + opt.desc + '</div>' +
        '</div>';
    }).join('');

    content.innerHTML =
        '<div class="round-question">' + q.question + '</div>' +
        '<div class="pref-choices">' + optsHtml + '</div>';

    actions.innerHTML = '<button class="btn btn-ghost btn-sm" id="skip-pref-btn">Pas de préférence</button>';

    // Handlers
    var cards = content.querySelectorAll('.pref-card');
    for (var i = 0; i < cards.length; i++) {
        (function(card) {
            card.addEventListener('click', function() {
                var opt = q.options[parseInt(card.getAttribute('data-idx'))];
                state.preferences[opt.key] = opt.value;
                card.classList.add('picked');
                toast('Préférence notée !', 'success');
                state.prefQuestionIndex++;
                state.round++;
                setTimeout(playRound, 600);
            });
        })(cards[i]);
    }

    document.getElementById('skip-pref-btn').addEventListener('click', function() {
        state.prefQuestionIndex++;
        state.round++;
        playRound();
    });
}

// --- Anime Pick Round ---

function renderAnimeRound() {
    var content = document.getElementById('game-content');
    var actions = document.getElementById('game-actions');

    content.innerHTML = '<div class="game-loading"><div class="spinner"></div><p>Recherche d\'animes...</p></div>';
    actions.innerHTML = '';

    getAnimesForRound().then(function(animes) {
        if (animes.length === 0) {
            content.innerHTML = '<div class="game-loading"><p>Aucun anime trouvé, passage au suivant...</p></div>';
            state.round++;
            setTimeout(playRound, 800);
            return;
        }

        var questions = [
            'Lequel te tente le plus ?',
            'Et parmi ceux-là ?',
            'Ton instinct te dit...',
            'Lequel t\'attire ?',
            'Un préféré ?',
        ];
        var question = questions[Math.min(state.round, questions.length - 1)];

        var cardsHtml = animes.map(function(a) {
            var genres = (a.genres || []).slice(0, 2).map(function(g) { return g.name; }).join(', ');
            var score = a.score ? '<span class="star">★</span> ' + a.score : '';
            var sep = a.score && genres ? ' · ' : '';
            var img = (a.images && a.images.jpg && a.images.jpg.image_url) || '';
            return '<div class="game-card" data-id="' + a.mal_id + '">' +
                '<img class="game-card-img" src="' + img + '" alt="' + esc(a.title) + '" loading="lazy">' +
                '<div class="game-card-body">' +
                    '<div class="game-card-title">' + esc(a.title) + '</div>' +
                    '<div class="game-card-meta">' + score + sep + genres + '</div>' +
                '</div>' +
            '</div>';
        }).join('');

        content.innerHTML =
            '<div class="round-question">' + question + '</div>' +
            '<div class="game-cards">' + cardsHtml + '</div>';

        actions.innerHTML =
            '<button class="btn btn-ghost btn-sm" id="none-seen-btn">Aucun vu</button>' +
            '<button class="btn btn-ghost btn-sm" id="none-like-btn">Aucun ne me parle</button>';

        // Card click handlers
        var gameCards = content.querySelectorAll('.game-card');
        for (var i = 0; i < gameCards.length; i++) {
            (function(card) {
                card.addEventListener('click', function() { onAnimePicked(card, animes); });
            })(gameCards[i]);
        }

        document.getElementById('none-seen-btn').addEventListener('click', function() {
            state.round++;
            playRound();
        });

        document.getElementById('none-like-btn').addEventListener('click', function() {
            for (var i = 0; i < animes.length; i++) {
                var gs = animes[i].genres || [];
                for (var j = 0; j < gs.length; j++) {
                    state.genreScores[gs[j].mal_id] = (state.genreScores[gs[j].mal_id] || 0) - 0.5;
                }
            }
            state.skippedRounds++;
            state.round++;
            playRound();
        });

    }).catch(function(err) {
        console.error('Round error:', err);
        content.innerHTML = '<div class="game-loading"><p>Erreur réseau. Passage au round suivant...</p></div>';
        state.round++;
        setTimeout(playRound, 1000);
    });
}

function onAnimePicked(card, animes) {
    var id = parseInt(card.getAttribute('data-id'));
    var anime = animes.find(function(a) { return a.mal_id === id; });
    if (!anime) return;

    // Visual feedback
    card.classList.add('picked');
    var allCards = card.closest('.game-cards').querySelectorAll('.game-card');
    for (var i = 0; i < allCards.length; i++) {
        if (allCards[i] !== card) allCards[i].classList.add('faded');
    }

    state.pickedAnimes.push(anime);
    state.animeCache.set(anime.mal_id, anime);

    var genres = anime.genres || [];
    for (var i = 0; i < genres.length; i++) {
        state.genreScores[genres[i].mal_id] = (state.genreScores[genres[i].mal_id] || 0) + 2;
    }
    var themes = anime.themes || [];
    for (var i = 0; i < themes.length; i++) {
        state.genreScores[themes[i].mal_id] = (state.genreScores[themes[i].mal_id] || 0) + 1;
    }

    prefetchRecos(anime.mal_id);

    var genreNames = genres.slice(0, 2).map(function(g) { return g.name; }).join(', ');
    if (genreNames) toast(genreNames + ' détecté !', 'success');

    state.round++;
    setTimeout(playRound, 700);
}

// --- Anime Pool Fetching ---

function getAnimesForRound() {
    var pickCount = 0;
    for (var i = 0; i <= state.round; i++) {
        if ((ROUND_TYPES[i] || 'pick') === 'pick') pickCount++;
    }
    var roundIndex = pickCount - 1;

    var genreIds;
    if (roundIndex <= 1) {
        var cat = state.selectedGenres[roundIndex % state.selectedGenres.length];
        genreIds = cat.genreIds;
    } else if (roundIndex === 3) {
        genreIds = getWildcardGenres();
    } else {
        genreIds = getTopGenres(2);
    }

    var gStr = genreIds.join(',');
    var poolKey = gStr + '_' + roundIndex;

    if (state.animePools[poolKey]) {
        return Promise.resolve(pickFromPool(poolKey));
    }

    var params = 'genres=' + gStr + '&order_by=score&sort=desc&limit=25&sfw=true';
    if (state.preferences.era === 'modern') params += '&start_date=2015-01-01';
    else if (state.preferences.era === 'classic') params += '&end_date=2014-12-31';

    var page = Math.floor(Math.random() * 3) + 1;

    return api('/anime?' + params + '&page=' + page).then(function(data) {
        state.animePools[poolKey] = (data.data || []).filter(isValidAnime);
        return pickFromPool(poolKey);
    }).catch(function() {
        return api('/top/anime?filter=bypopularity&limit=25&sfw=true').then(function(data) {
            state.animePools[poolKey] = (data.data || []).filter(isValidAnime);
            return pickFromPool(poolKey);
        }).catch(function() {
            return [];
        });
    });
}

function pickFromPool(poolKey) {
    var pool = state.animePools[poolKey] || [];
    var unseen = pool.filter(function(a) { return !state.seenIds.has(a.mal_id); });
    var picks = shuffleArray(unseen).slice(0, 5);

    var filtered = picks.filter(function(a) {
        if (state.preferences.length === 'short' && a.episodes > 30) return false;
        if (state.preferences.length === 'long' && a.episodes && a.episodes < 40) return false;
        return true;
    });

    var result = filtered.length >= 3 ? filtered.slice(0, 5) : picks.slice(0, 5);

    for (var i = 0; i < result.length; i++) {
        state.seenIds.add(result[i].mal_id);
        state.animeCache.set(result[i].mal_id, result[i]);
    }

    return result;
}

function getTopGenres(n) {
    var entries = Object.entries(state.genreScores);
    entries.sort(function(a, b) { return b[1] - a[1]; });
    var top = entries.slice(0, n).map(function(e) { return parseInt(e[0]); });
    return top.length ? top : (state.selectedGenres[0] ? state.selectedGenres[0].genreIds : [1]);
}

function getWildcardGenres() {
    var topGenre = getTopGenres(1)[0];
    var adjacent = ADJACENT_GENRES[topGenre] || [1, 10, 24];
    return [adjacent[Math.floor(Math.random() * adjacent.length)]];
}

function prefetchRecos(malId) {
    if (state.recoCache.has(malId)) return;
    api('/anime/' + malId + '/recommendations').then(function(data) {
        state.recoCache.set(malId, data.data || []);
    }).catch(function() {
        state.recoCache.set(malId, []);
    });
}

// ============================================================
// RESULTS
// ============================================================

function showResults() {
    showScreen('results');
    var revealEl = document.getElementById('personality-reveal');
    var tasteEl = document.getElementById('taste-profile');
    var gridEl = document.getElementById('results-grid');

    revealEl.innerHTML = '<div class="game-loading"><div class="spinner"></div><p>Analyse de ton profil...</p></div>';
    tasteEl.innerHTML = '';
    gridEl.innerHTML = '';

    var promises = state.pickedAnimes
        .filter(function(a) { return !state.recoCache.has(a.mal_id); })
        .map(function(a) { return prefetchRecosAsync(a.mal_id); });

    Promise.all(promises).then(function() {
        return buildRecommendations();
    }).then(function() {
        renderPersonality(revealEl);
        renderTasteProfile(tasteEl);
        renderRecommendations(gridEl);
    }).catch(function(err) {
        console.error('Results error:', err);
        revealEl.innerHTML = '<p style="color:var(--text2)">Erreur lors du calcul. Réessaie !</p>';
    });
}

function prefetchRecosAsync(malId) {
    return api('/anime/' + malId + '/recommendations').then(function(data) {
        state.recoCache.set(malId, data.data || []);
    }).catch(function() {
        state.recoCache.set(malId, []);
    });
}

function buildRecommendations() {
    var allRecos = new Map();
    var pickedIds = new Set(state.pickedAnimes.map(function(a) { return a.mal_id; }));

    for (var pi = 0; pi < state.pickedAnimes.length; pi++) {
        var anime = state.pickedAnimes[pi];
        var recos = state.recoCache.get(anime.mal_id) || [];
        for (var ri = 0; ri < recos.length; ri++) {
            var entry = recos[ri].entry;
            if (!entry || pickedIds.has(entry.mal_id)) continue;
            if (allRecos.has(entry.mal_id)) {
                var ex = allRecos.get(entry.mal_id);
                ex.votes += recos[ri].votes || 1;
                ex.sourceCount++;
            } else {
                allRecos.set(entry.mal_id, { anime: entry, votes: recos[ri].votes || 1, sourceCount: 1 });
            }
        }
    }

    var candidates = Array.from(allRecos.values())
        .sort(function(a, b) { return (b.sourceCount * 10 + b.votes) - (a.sourceCount * 10 + a.votes); })
        .slice(0, 25);

    var detailPromises = candidates.map(function(c) {
        if (state.animeCache.has(c.anime.mal_id)) {
            return Promise.resolve(state.animeCache.get(c.anime.mal_id));
        }
        return api('/anime/' + c.anime.mal_id).then(function(data) {
            if (data.data) { state.animeCache.set(c.anime.mal_id, data.data); return data.data; }
            return null;
        }).catch(function() { return null; });
    });

    return Promise.all(detailPromises).then(function(details) {
        var scored = [];
        var totalPicked = state.pickedAnimes.length;

        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i];
            var detail = details[i];
            if (!detail) continue;

            if (state.preferences.length === 'short' && detail.episodes > 30) continue;
            if (state.preferences.length === 'long' && detail.episodes && detail.episodes < 40) continue;
            if (state.preferences.era === 'modern') {
                var year = detail.year || (detail.aired && detail.aired.prop && detail.aired.prop.from && detail.aired.prop.from.year);
                if (year && year < 2015) continue;
            }
            if (state.preferences.era === 'classic') {
                var year2 = detail.year || (detail.aired && detail.aired.prop && detail.aired.prop.from && detail.aired.prop.from.year);
                if (year2 && year2 >= 2015) continue;
            }

            var score = 0;
            score += (c.sourceCount / totalPicked) * 100 * 0.40;

            var maxVotes = 1;
            for (var mv = 0; mv < candidates.length; mv++) { if (candidates[mv].votes > maxVotes) maxVotes = candidates[mv].votes; }
            score += (c.votes / maxVotes) * 100 * 0.15;

            var genreMatch = 0;
            var dg = detail.genres || [];
            for (var gi = 0; gi < dg.length; gi++) genreMatch += (state.genreScores[dg[gi].mal_id] || 0);
            var dt = detail.themes || [];
            for (var ti = 0; ti < dt.length; ti++) genreMatch += (state.genreScores[dt[ti].mal_id] || 0) * 0.5;

            var maxGenre = 1;
            var gsValues = Object.values(state.genreScores);
            for (var gv = 0; gv < gsValues.length; gv++) { if (gsValues[gv] > maxGenre) maxGenre = gsValues[gv]; }
            score += Math.min((genreMatch / (maxGenre * 3)) * 100, 100) * 0.35;
            score += (detail.score ? (detail.score / 10) * 100 : 50) * 0.10;

            if (state.preferences.mood === 'dark' && dg.some(function(g) { return [7,8,14,37,41].indexOf(g.mal_id) >= 0; })) score += 5;
            if (state.preferences.mood === 'light' && dg.some(function(g) { return [4,22,36].indexOf(g.mal_id) >= 0; })) score += 5;

            score = Math.min(Math.round(score), 99);
            score = Math.max(score, 8);

            scored.push({ anime: detail, score: score, sourceCount: c.sourceCount });
        }

        scored.sort(function(a, b) { return b.score - a.score; });
        state.recommendations = scored.slice(0, 20);
    });
}

function computePersonality() {
    var best = PERSONALITIES[0];
    var bestScore = -Infinity;
    for (var i = 0; i < PERSONALITIES.length; i++) {
        var p = PERSONALITIES[i];
        var score = 0;
        for (var j = 0; j < p.genres.length; j++) {
            score += state.genreScores[p.genres[j]] || 0;
        }
        if (score > bestScore) { bestScore = score; best = p; }
    }
    return best;
}

function renderPersonality(el) {
    var p = computePersonality();
    el.innerHTML =
        '<div class="personality-icon">' + p.icon + '</div>' +
        '<div class="personality-name">' + p.name + '</div>' +
        '<div class="personality-desc">' + p.desc + '</div>';
}

function renderTasteProfile(el) {
    var cats = GENRE_CATEGORIES.map(function(cat) {
        var score = 0;
        for (var i = 0; i < cat.genreIds.length; i++) score += state.genreScores[cat.genreIds[i]] || 0;
        return { id: cat.id, name: cat.name, icon: cat.icon, score: score };
    });

    var maxScore = 1;
    for (var i = 0; i < cats.length; i++) { if (cats[i].score > maxScore) maxScore = cats[i].score; }

    var colors = { action:'#dc2626', romance:'#ec4899', mystery:'#7c3aed', scifi:'#0891b2', comedy:'#eab308', drama:'#059669', fantasy:'#6366f1', horror:'#44403c' };

    el.innerHTML = cats.map(function(cat) {
        var pct = Math.round((Math.max(cat.score, 0) / maxScore) * 100);
        var color = colors[cat.id] || '#e94560';
        var label = cat.name.split('/')[0].trim();
        return '<div class="taste-row">' +
            '<span class="taste-label">' + cat.icon + ' ' + label + '</span>' +
            '<div class="taste-bar-bg"><div class="taste-bar-fill" style="width:' + pct + '%;background:' + color + '"></div></div>' +
            '<span class="taste-value">' + pct + '%</span>' +
        '</div>';
    }).join('');
}

function renderRecommendations(el) {
    if (state.recommendations.length === 0) {
        el.innerHTML = '<p style="text-align:center;color:var(--text3);grid-column:1/-1;">Pas assez de données. Essaie de sélectionner plus d\'animes !</p>';
        return;
    }

    el.innerHTML = state.recommendations.map(function(r) {
        var anime = r.anime;
        var score = r.score;
        var cls = score >= 70 ? 'high' : score >= 40 ? 'mid' : 'low';
        var genres = (anime.genres || []).slice(0, 3);
        var malScore = anime.score ? '★ ' + anime.score : '';
        var img = (anime.images && anime.images.jpg) ? (anime.images.jpg.large_image_url || anime.images.jpg.image_url || '') : '';

        return '<div class="reco-card" data-id="' + anime.mal_id + '">' +
            '<div class="reco-card-img-wrap">' +
                '<img src="' + img + '" alt="' + esc(anime.title) + '" loading="lazy">' +
                '<span class="compat-badge ' + cls + '">' + score + '%</span>' +
                (malScore ? '<span class="mal-badge">' + malScore + '</span>' : '') +
            '</div>' +
            '<div class="reco-card-body">' +
                '<div class="reco-card-title">' + esc(anime.title) + '</div>' +
                '<div class="reco-card-genres">' +
                    genres.map(function(g) { return '<span class="genre-tag">' + esc(g.name) + '</span>'; }).join('') +
                '</div>' +
            '</div>' +
        '</div>';
    }).join('');
}

// ============================================================
// PROFILE SCREEN
// ============================================================

function renderProfile() {
    var p = state.profile;
    if (!p) return;

    document.getElementById('profile-header').innerHTML =
        '<div class="profile-avatar" style="background:' + p.color + '">' + p.username.charAt(0).toUpperCase() + '</div>' +
        '<div class="profile-name">' + esc(p.username) + '</div>' +
        '<div class="profile-date">Membre depuis le ' + new Date(p.createdAt).toLocaleDateString('fr-FR') + '</div>';

    var lastSession = p.sessions[0];
    document.getElementById('profile-personality').innerHTML = lastSession
        ? '<h3>Dernière personnalité</h3><p style="color:var(--text2)">' + lastSession.personality + '</p>'
        : '<h3>Aucune session encore</h3><p style="color:var(--text3)">Lance une session pour découvrir ta personnalité anime !</p>';

    var allLiked = [];
    for (var i = 0; i < p.sessions.length; i++) allLiked = allLiked.concat(p.sessions[i].likedAnimes || []);
    var seen = {};
    var uniqueLiked = allLiked.filter(function(a) { if (seen[a.mal_id]) return false; seen[a.mal_id] = true; return true; });

    document.getElementById('profile-liked').innerHTML = uniqueLiked.length
        ? '<h3>Animes aimés (' + uniqueLiked.length + ')</h3><div class="profile-anime-list">' +
          uniqueLiked.map(function(a) {
              return '<div class="profile-anime-chip"><img src="' + a.image + '" alt="' + esc(a.title) + '"><span>' + esc(a.title) + '</span></div>';
          }).join('') + '</div>'
        : '';

    var allRecos = [];
    for (var i = 0; i < p.sessions.length; i++) allRecos = allRecos.concat(p.sessions[i].recommendations || []);
    var seenR = {};
    var uniqueRecos = allRecos.filter(function(a) { if (seenR[a.mal_id]) return false; seenR[a.mal_id] = true; return true; }).slice(0, 15);

    document.getElementById('profile-saved').innerHTML = uniqueRecos.length
        ? '<h3>Recommandations sauvegardées</h3><div class="profile-anime-list">' +
          uniqueRecos.map(function(a) {
              return '<div class="profile-anime-chip"><img src="' + a.image + '" alt="' + esc(a.title) + '"><span>' + esc(a.title) + ' (' + a.score + '%)</span></div>';
          }).join('') + '</div>'
        : '';
}

// ============================================================
// ANIME MODAL
// ============================================================

function openModal(anime, compatScore) {
    var img = (anime.images && anime.images.jpg) ? (anime.images.jpg.large_image_url || anime.images.jpg.image_url || '') : '';
    document.getElementById('modal-img').src = img;
    document.getElementById('modal-img').alt = anime.title;
    document.getElementById('modal-title').textContent = anime.title;
    document.getElementById('modal-score').textContent = anime.score ? '★ ' + anime.score : 'N/A';
    document.getElementById('modal-type').textContent = anime.type || '';
    document.getElementById('modal-episodes').textContent = anime.episodes ? anime.episodes + ' ép.' : '';
    document.getElementById('modal-status').textContent = anime.status || '';

    var allGenres = (anime.genres || []).concat(anime.themes || []);
    document.getElementById('modal-genres').innerHTML = allGenres.map(function(g) {
        return '<span class="genre-tag">' + esc(g.name) + '</span>';
    }).join('');

    document.getElementById('modal-synopsis').textContent = anime.synopsis || 'Synopsis non disponible.';

    var compatEl = document.getElementById('modal-compat');
    if (compatScore !== undefined) {
        compatEl.classList.remove('hidden');
        document.getElementById('modal-compat-fill').style.width = compatScore + '%';
        document.getElementById('modal-compat-text').textContent = compatScore + '% compatible';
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

// ============================================================
// UTILITIES
// ============================================================

function esc(text) {
    var d = document.createElement('div');
    d.textContent = text || '';
    return d.innerHTML;
}

function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }

function shuffleArray(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var temp = a[i]; a[i] = a[j]; a[j] = temp;
    }
    return a;
}

function isValidAnime(anime) {
    return anime && anime.mal_id && anime.images && anime.images.jpg && anime.images.jpg.image_url && anime.title && anime.rating !== 'Rx - Hentai';
}

// ============================================================
// EVENT LISTENERS & INIT
// ============================================================

function init() {
    console.log('[AnimeMatch] Initializing...');

    // Welcome screen events
    document.getElementById('username-input').addEventListener('input', function(e) {
        document.getElementById('start-btn').disabled = e.target.value.trim().length < 1;
    });
    document.getElementById('username-input').addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && e.target.value.trim()) startNewSession(e.target.value.trim());
    });
    document.getElementById('start-btn').addEventListener('click', function() {
        var name = document.getElementById('username-input').value.trim();
        if (name) startNewSession(name);
    });
    document.getElementById('new-session-btn').addEventListener('click', function() {
        resetGameState();
        showScreen('genres');
        initGenreSelection();
    });
    document.getElementById('profile-btn').addEventListener('click', function() {
        showScreen('profile');
        renderProfile();
    });

    // Genre screen events
    document.getElementById('genre-grid').addEventListener('click', onGenreCardClick);
    document.getElementById('genres-go-btn').addEventListener('click', onGenresGoClick);

    // Game screen events
    document.getElementById('see-results-btn').addEventListener('click', function() { showResults(); });

    // Results screen events
    document.getElementById('restart-btn').addEventListener('click', function() {
        resetGameState();
        showScreen('genres');
        initGenreSelection();
    });
    document.getElementById('save-btn').addEventListener('click', function() {
        if (!state.profile) return;
        var session = {
            date: Date.now(),
            personality: computePersonality().name,
            likedAnimes: state.pickedAnimes.map(function(a) {
                return { mal_id: a.mal_id, title: a.title, image: (a.images && a.images.jpg && a.images.jpg.small_image_url) || '' };
            }),
            recommendations: state.recommendations.slice(0, 10).map(function(r) {
                return { mal_id: r.anime.mal_id, title: r.anime.title, image: (r.anime.images && r.anime.images.jpg && r.anime.images.jpg.small_image_url) || '', score: r.score };
            }),
        };
        state.profile.sessions.unshift(session);
        if (state.profile.sessions.length > 10) state.profile.sessions.length = 10;
        for (var i = 0; i < state.pickedAnimes.length; i++) {
            if (state.profile.allLikedIds.indexOf(state.pickedAnimes[i].mal_id) < 0) {
                state.profile.allLikedIds.push(state.pickedAnimes[i].mal_id);
            }
        }
        saveProfile(state.profile);
        toast('Sauvegardé !', 'success');
    });

    // Reco card click -> modal
    document.getElementById('results-grid').addEventListener('click', function(e) {
        var card = e.target.closest('.reco-card');
        if (!card) return;
        var id = parseInt(card.getAttribute('data-id'));
        var r = state.recommendations.find(function(x) { return x.anime.mal_id === id; });
        if (r) openModal(r.anime, r.score);
    });

    // Profile screen events
    document.getElementById('back-home-btn').addEventListener('click', function() {
        showScreen('welcome');
        initWelcome();
    });
    document.getElementById('clear-data-btn').addEventListener('click', function() {
        if (confirm('Supprimer toutes tes données ? Cette action est irréversible.')) {
            localStorage.removeItem(STORAGE_KEY);
            state.profile = null;
            showScreen('welcome');
            initWelcome();
            toast('Données supprimées', 'info');
        }
    });

    // Modal events
    document.getElementById('modal-close').addEventListener('click', closeModal);
    document.querySelector('.modal-overlay').addEventListener('click', closeModal);
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeModal(); });

    // Start
    initWelcome();
    console.log('[AnimeMatch] Ready!');
}

// Run init when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

})();
