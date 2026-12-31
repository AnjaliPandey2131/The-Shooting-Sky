/* -------------------------------------------------------------
   SHOOTING SKY — Popali Character Manifest & Dialogue Libraries
   Pure data module: zero Canvas/DOM/Firebase dependencies.

   Active worlds in this implementation:
     - earth (Stickman / Explorer — playful, friendly, curious)
     - moon  (Astronaut — mysterious, cheeky, slightly unsettling)

   Future world slots (NOT implemented yet; strictly disabled):
     - mars  (impatient, aggressive, sarcastic)
     - cyber (intelligent, artificial, mysterious)
     - abyss (ancient, lonely, atmospheric)
   ------------------------------------------------------------- */

export const POPALI_NAME = 'Popali';
export const POPALI_TITLE = 'The Girl of the Skies';

/** Exact paths to the 14 individually extracted transparent PNG expressions. */
export const POPALI_EXPRESSIONS = Object.freeze({
    happy:       'assets/images/popali/happy.png',
    playful:     'assets/images/popali/playful.png',
    mischievous: 'assets/images/popali/mischievous.png',
    surprised:   'assets/images/popali/surprised.png',
    curious:     'assets/images/popali/curious.png',
    worried:     'assets/images/popali/worried.png',
    serious:     'assets/images/popali/serious.png',
    laughing:    'assets/images/popali/laughing.png',
    sleepy:      'assets/images/popali/sleepy.png',
    shocked:     'assets/images/popali/shocked.png',
    determined:  'assets/images/popali/determined.png',
    teasing:     'assets/images/popali/teasing.png',
    mysterious:  'assets/images/popali/mysterious.png',
    bye_bye:     'assets/images/popali/bye_bye.png'
});

/** Only Earth Orbit and Moon Base are enabled in this release. */
export const POPALI_WORLD_PROFILES = Object.freeze({
    earth: Object.freeze({
        enabled: true,
        playerArchetype: 'stickman',
        personality: 'playful_friendly_curious',
        accentColor: '#38bdf8',
        glowColor: '#fde047',
        auraTint: 'rgba(56, 189, 248, 0.24)'
    }),
    moon: Object.freeze({
        enabled: true,
        playerArchetype: 'astronaut',
        personality: 'mysterious_cheeky_observant',
        accentColor: '#7dd3fc',
        glowColor: '#fef08a',
        auraTint: 'rgba(147, 197, 253, 0.22)'
    }),
    // Future-world architecture stubs (intentionally inactive)
    mars:  Object.freeze({ enabled: false, personality: 'impatient_aggressive_sarcastic' }),
    cyber: Object.freeze({ enabled: false, personality: 'intelligent_artificial_mysterious' }),
    abyss: Object.freeze({ enabled: false, personality: 'ancient_lonely_atmospheric' })
});

export const POPALI_ENABLED_WORLDS = Object.freeze(
    Object.keys(POPALI_WORLD_PROFILES).filter((id) => POPALI_WORLD_PROFILES[id].enabled)
);

/** Event selection priorities (higher number wins when multiple occurred in the window). */
export const POPALI_EVENT_PRIORITY = Object.freeze({
    boss_encounter:      100,
    corner_camping:       90,
    low_health:           80,
    rare_collection:      70,
    repeated_dodging:     60,
    coin_collection:      52,
    survived_attack:      50,
    moved_after_camping:  46,
    stationary:           44,
    active_movement:      40,
    world_intro:          30,
    ambient:              20
});

/**
 * Curated dialogue libraries separated strictly by world.
 * Earth Orbit NEVER calls the player an astronaut.
 */
export const POPALI_DIALOGUES = Object.freeze({
    earth: Object.freeze({
        world_intro: [
            { id: 'e_intro_1', text: 'Helloooo, little explorer! Finally decided to visit?', expression: 'happy' },
            { id: 'e_intro_2', text: 'Welcome back! Did you miss me?', expression: 'playful' },
            { id: 'e_intro_3', text: "Ohooo! Look who's exploring my favourite sky!", expression: 'laughing' }
        ],
        active_movement: [
            { id: 'e_move_1', text: "You don't like staying in one place, do you?", expression: 'curious' },
            { id: 'e_move_2', text: 'Whoa! Quick reflexes!', expression: 'surprised' },
            { id: 'e_move_3', text: "I see you're enjoying the chase.", expression: 'playful' }
        ],
        stationary: [
            { id: 'e_stat_1', text: 'Taking a little breather up here?', expression: 'sleepy' },
            { id: 'e_stat_2', text: 'Just standing still? The sky never waits!', expression: 'teasing' }
        ],
        corner_camping: [
            { id: 'e_camp_1', text: 'Awww, taking shelter in the corner? Smart move!', expression: 'teasing' },
            { id: 'e_camp_2', text: 'Umm… are you planning to live there?', expression: 'curious' },
            { id: 'e_camp_3', text: 'Ohhh, hiding in the corner again? I can see you!', expression: 'mischievous' },
            { id: 'e_camp_4', text: 'Hehe… you really like that little corner, don’t you?', expression: 'playful' }
        ],
        moved_after_camping: [
            { id: 'e_un_1', text: 'Aha! Finally leaving your secret spot?', expression: 'laughing' },
            { id: 'e_un_2', text: 'Good call! Much better out in the open.', expression: 'happy' }
        ],
        coin_collection: [
            { id: 'e_coin_1', text: 'Oooo! Found something shiny?', expression: 'surprised' },
            { id: 'e_coin_2', text: 'Nice catch! I saw that!', expression: 'happy' },
            { id: 'e_coin_3', text: "You're getting greedy with those shiny things!", expression: 'teasing' }
        ],
        rare_collection: [
            { id: 'e_rare_1', text: 'Whoa! A rare gem? Lucky explorer!', expression: 'shocked' },
            { id: 'e_rare_2', text: 'Ooh, shiny treasure! Keep grabbing those!', expression: 'happy' }
        ],
        repeated_dodging: [
            { id: 'e_dodge_1', text: 'Whoa! Those dodges are seriously slick!', expression: 'determined' },
            { id: 'e_dodge_2', text: "You're dancing right through the stars!", expression: 'laughing' }
        ],
        survived_attack: [
            { id: 'e_surv_1', text: 'That was close! Even I got worried.', expression: 'worried' },
            { id: 'e_surv_2', text: 'Hehe! You survived that one!', expression: 'happy' },
            { id: 'e_surv_3', text: "Okayyy, you're better than I expected.", expression: 'playful' }
        ],
        low_health: [
            { id: 'e_low_1', text: 'Hey! Grab some coins before your energy runs out!', expression: 'worried' },
            { id: 'e_low_2', text: 'Whoa, running low! Stay sharp, explorer!', expression: 'serious' }
        ],
        boss_encounter: [
            { id: 'e_boss_1', text: 'Big trouble ahead! Watch those lanes!', expression: 'determined' },
            { id: 'e_boss_2', text: 'Oh no, it noticed you! Dodge and shine!', expression: 'shocked' }
        ],
        ambient: [
            { id: 'e_amb_1', text: 'Beautiful view, right? I decorated it myself!', expression: 'happy' },
            { id: 'e_amb_2', text: "Do you ever wonder who's watching the stars?", expression: 'mysterious' },
            { id: 'e_amb_3', text: "Wait, wait! I haven't finished talking!", expression: 'bye_bye' }
        ]
    }),

    moon: Object.freeze({
        world_intro: [
            { id: 'm_intro_1', text: 'Pssst… welcome to the Moon.', expression: 'mysterious' },
            { id: 'm_intro_2', text: "It's quieter here. Don't you think?", expression: 'curious' },
            { id: 'm_intro_3', text: "Hehe… I have a feeling you'll like this place.", expression: 'mischievous' }
        ],
        active_movement: [
            { id: 'm_move_1', text: 'Hmm… interesting moves.', expression: 'curious' },
            { id: 'm_move_2', text: "I almost couldn't follow you!", expression: 'surprised' },
            { id: 'm_move_3', text: 'Careful. The Moon has its own little surprises.', expression: 'mischievous' }
        ],
        stationary: [
            { id: 'm_stat_1', text: 'Staring at the craters, astronaut?', expression: 'sleepy' },
            { id: 'm_stat_2', text: "I wouldn't stand there for too long. Just saying!", expression: 'serious' }
        ],
        corner_camping: [
            { id: 'm_camp_1', text: 'Awww, taking shelter in the corner? Smart move!', expression: 'teasing' },
            { id: 'm_camp_2', text: 'Umm… are you planning to live there?', expression: 'curious' },
            { id: 'm_camp_3', text: "Ohhh, you're saving yourself in the corner? Wait… I'm coming there!", expression: 'mischievous' },
            { id: 'm_camp_4', text: "You really think I can't reach that corner?", expression: 'serious' }
        ],
        moved_after_camping: [
            { id: 'm_un_1', text: 'Smart astronaut. Stepping out of the shadow.', expression: 'playful' },
            { id: 'm_un_2', text: 'Hehe… felt safer moving, didn’t it?', expression: 'teasing' }
        ],
        coin_collection: [
            { id: 'm_coin_1', text: 'Collecting lunar dust… or shiny coins?', expression: 'curious' },
            { id: 'm_coin_2', text: 'Nice catch. The surface noticed that.', expression: 'mischievous' }
        ],
        rare_collection: [
            { id: 'm_rare_1', text: 'A rare gem on the Moon… keep it close.', expression: 'surprised' },
            { id: 'm_rare_2', text: 'Ooo! Even the shadows want that treasure.', expression: 'mysterious' }
        ],
        repeated_dodging: [
            { id: 'm_dodge_1', text: 'Light feet for a heavy suit, astronaut.', expression: 'laughing' },
            { id: 'm_dodge_2', text: "Wait… you're dodging better than I predicted!", expression: 'determined' }
        ],
        survived_attack: [
            { id: 'm_surv_1', text: "Still here? I thought I'd lost you.", expression: 'surprised' },
            { id: 'm_surv_2', text: 'That was close. Very close.', expression: 'worried' },
            { id: 'm_surv_3', text: "Hmm… you're not giving up, are you?", expression: 'serious' }
        ],
        low_health: [
            { id: 'm_low_1', text: 'Low energy on the Moon… not a cozy feeling.', expression: 'worried' },
            { id: 'm_low_2', text: 'Find coins fast, astronaut. The core is hungry.', expression: 'serious' }
        ],
        boss_encounter: [
            { id: 'm_boss_1', text: 'Something woke up above the craters…', expression: 'shocked' },
            { id: 'm_boss_2', text: 'Stay focused! The Moon is watching this fight.', expression: 'determined' }
        ],
        ambient: [
            { id: 'm_amb_1', text: 'You know… this place remembers everyone.', expression: 'mysterious' },
            { id: 'm_amb_2', text: 'Did you hear that?', expression: 'shocked' },
            { id: 'm_amb_3', text: 'Something moved beneath the surface. Never mind.', expression: 'mysterious' },
            { id: 'm_amb_4', text: "I wouldn't stand there for too long. Just saying!", expression: 'teasing' }
        ]
    })
});

export function isPopaliWorldEnabled(worldId) {
    return Boolean(POPALI_WORLD_PROFILES[worldId]?.enabled && POPALI_DIALOGUES[worldId]);
}
