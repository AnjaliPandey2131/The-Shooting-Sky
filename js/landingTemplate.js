/* Auto-extracted from Stitch landing_page_cinematic_redesign/code.html */
export const LANDING_HTML = `
  <!-- MINIMAL CINEMATIC HEADER -->
  <header class="sticky top-0 z-40 w-full border-b border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface/95 dark:bg-dark-surface/95">
    <div class="max-w-7xl mx-auto px-4 md:px-8 h-16 md:h-20 flex items-center justify-between gap-2 sm:gap-4">
      <!-- Left: Orbital Emblem & Wordmark -->
      <a href="#top" class="inline-flex items-center gap-2 sm:gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary rounded min-w-0">
        <span class="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-primary dark:text-dark-primary shrink-0">
          <svg class="w-4 h-4 sm:w-5 sm:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="5"></circle>
            <ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(-24 12 12)"></ellipse>
          </svg>
        </span>
        <span class="font-display text-headline-md tracking-tight text-light-on-surface dark:text-dark-on-surface truncate" data-design-text-token="headline-md">SHOOTING SKY</span>
      </a>

      <!-- Right: Navigation & Controls -->
      <div class="flex items-center gap-1.5 sm:gap-3 shrink-0">
        <nav aria-label="Primary" class="hidden lg:flex items-center gap-1 mr-2">
          <a href="#galaxy-map" class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">
            <span data-design-text-token="label-lg">Universe</span>
          </a>
          <a href="#game-modes" class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">
            <span data-design-text-token="label-lg">Modes</span>
          </a>
          <a href="#gameplay" class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">
            <span data-design-text-token="label-lg">Gameplay</span>
          </a>
          <a href="#armory" class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">
            <span data-design-text-token="label-lg">Armory</span>
          </a>
          <a href="#controls" class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">
            <span data-design-text-token="label-lg">Controls</span>
          </a>
        </nav>

        <!-- Sound Toggle -->
        <button id="sound-toggle" type="button" aria-label="Toggle cosmic audio" aria-pressed="true" class="hidden sm:inline-flex items-center justify-center w-10 h-10 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary dark:hover:border-dark-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary">
          <svg id="sound-icon-on" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
          </svg>
          <svg id="sound-icon-off" class="w-4 h-4 hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
            <line x1="22" y1="9" x2="16" y2="15"></line>
            <line x1="16" y1="9" x2="22" y2="15"></line>
          </svg>
        </button>

        <!-- Theme Switch -->
        <button id="theme-toggle" data-theme-toggle type="button" aria-label="Switch theme between Midnight Space and Solar Sky" class="inline-flex items-center gap-2 px-3 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant text-label-sm font-label whitespace-nowrap shrink-0 hover:border-light-primary dark:hover:border-dark-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary">
          <svg class="w-4 h-4 text-solar-amber" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>
          </svg>
          <span id="theme-label" class="theme-label hidden sm:inline text-label-sm" data-design-text-token="label-sm">Midnight Space</span>
        </button>

        <!-- Sign In -->
        <button type="button" data-auth-cta class="inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-lg hover:opacity-95 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary">
          <span data-design-text-token="label-lg">Sign In</span>
        </button>

        <!-- Mobile Menu Toggle -->
        <button id="mobile-menu-btn" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="mobile-nav" class="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
      </div>
    </div>

    <!-- Mobile Navigation Drawer -->
    <div id="mobile-nav" hidden class="lg:hidden border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-5 py-4">
      <nav aria-label="Mobile" class="flex flex-col gap-2">
        <a href="#galaxy-map" data-mobile-nav-link class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface dark:text-dark-on-surface">Universe</a>
        <a href="#game-modes" data-mobile-nav-link class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface dark:text-dark-on-surface">Game Modes</a>
        <a href="#gameplay" data-mobile-nav-link class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface dark:text-dark-on-surface">Gameplay</a>
        <a href="#armory" data-mobile-nav-link class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface dark:text-dark-on-surface">Armory</a>
        <a href="#controls" data-mobile-nav-link class="px-3 py-2 rounded text-label-lg font-label text-light-on-surface dark:text-dark-on-surface">Controls</a>
      </nav>
    </div>
  </header>

  <main>

    <!-- =================================================================== -->
    <!-- 1. FULL-WIDTH CINEMATIC HERO — EARTH FROM SPACE & COSMIC HORIZON    -->
    <!-- =================================================================== -->
    <section id="hero" aria-label="Shooting Sky Cinematic Hero" class="relative min-h-[620px] lg:min-h-[calc(100vh-5rem)] w-full overflow-hidden bg-dark-surface-dim text-ice-white flex items-center justify-center">
      <!-- Earth Artwork Fallback + Looping Earth Revolution Hero Video -->
      <img src="assets/stitch/worlds/image_1.png" alt="" aria-hidden="true" class="absolute inset-0 w-full h-full object-cover object-center opacity-80 pointer-events-none">
      <video id="hero-earth-video" data-parallax="0.14" autoplay loop muted playsinline preload="auto" poster="assets/stitch/worlds/image_1.png" class="absolute inset-0 w-full h-[112%] -top-[6%] object-cover object-center opacity-0 transition-opacity duration-700 pointer-events-none will-change-transform" aria-hidden="true">
        <source src="assets/earth-bg.mp4" type="video/mp4">
      </video>

      <!-- Subtle Twinkling Starfield Canvas -->
      <canvas id="hero-starfield" data-parallax="0.08" class="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true"></canvas>

      <!-- Deep Space Vignette, Nebula Glow & Curved Earth Horizon Aura -->
      <div class="absolute inset-0 nebula-ambient pointer-events-none" aria-hidden="true"></div>
      <div class="absolute inset-0 bg-gradient-to-b from-dark-surface-dim/65 via-dark-surface-dim/20 to-dark-surface-dim" aria-hidden="true"></div>
      <div class="absolute inset-0 earth-horizon-glow animate-horizon pointer-events-none" aria-hidden="true"></div>

      <!-- Curved Glowing Earth Horizon Silhouette at Bottom (Parallax Rim) -->
      <svg data-parallax="-0.06" class="absolute bottom-0 left-0 w-full h-44 md:h-64 pointer-events-none will-change-transform" viewBox="0 0 1440 240" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="earth-rim" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#35D6D0" stop-opacity="0.12"></stop>
            <stop offset="50%" stop-color="#5DF3EC" stop-opacity="0.9"></stop>
            <stop offset="100%" stop-color="#35D6D0" stop-opacity="0.12"></stop>
          </linearGradient>
          <linearGradient id="earth-fill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#0C3B75" stop-opacity="0.72"></stop>
            <stop offset="100%" stop-color="#030E21" stop-opacity="1"></stop>
          </linearGradient>
        </defs>
        <path d="M0,210 Q720,40 1440,210 L1440,240 L0,240 Z" fill="url(#earth-fill)"></path>
        <path d="M0,210 Q720,40 1440,210" fill="none" stroke="url(#earth-rim)" stroke-width="3"></path>
      </svg>

      <!-- Centered Cinematic Hero Copy & Actions -->
      <div class="relative z-10 max-w-4xl mx-auto w-full px-5 md:px-8 pt-16 pb-20 lg:pt-20 lg:pb-24 text-center flex flex-col items-center">
        <h1 class="hero-stagger hero-stagger-1 font-display text-display-lg-mobile md:text-display-lg tracking-tight text-ice-white uppercase" data-design-text-token="display-lg">
          SHOOTING SKY
        </h1>

        <p class="hero-stagger hero-stagger-2 mt-4 font-display text-display-md-mobile md:text-display-md text-dark-primary tracking-tight" data-design-text-token="display-md">
          BEYOND THE ORBIT. BEYOND SURVIVAL.
        </p>

        <p class="hero-stagger hero-stagger-3 mt-5 max-w-xl text-body-lg text-[#C9D6EA]" data-design-text-token="body-lg">
          Explore five extraordinary worlds. Face cosmic dangers. Challenge your limits.
        </p>

        <!-- Primary & Secondary CTAs -->
        <div class="hero-stagger hero-stagger-4 flex flex-wrap items-center justify-center gap-4 pt-8">
          <button type="button" data-auth-cta class="motion-cta inline-flex items-center gap-3 px-6 py-3.5 rounded bg-[#35D6D0] text-[#003E3B] font-label text-label-lg font-semibold hover:bg-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary">
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"></path>
            </svg>
            <span data-design-text-token="label-lg">CONTINUE WITH GOOGLE</span>
          </button>

          <a href="#galaxy-map" class="motion-cta inline-flex items-center gap-2 px-6 py-3.5 rounded border border-dark-primary/50 bg-[#081529]/80 text-ice-white font-label text-label-lg hover:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary">
            <span data-design-text-token="label-lg">EXPLORE THE UNIVERSE</span>
            <svg class="w-4 h-4 arrow-nudge" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 12h14"></path>
              <path d="m12 5 7 7-7 7"></path>
            </svg>
          </a>
        </div>

        <!-- Interactive Auth Status Banner (reveals on Sign In click) -->
        <div id="auth-status-panel" hidden class="mt-6 w-full max-w-lg rounded-md border border-dark-primary/50 bg-[#0B1930]/95 p-4 flex items-center justify-between gap-4 text-left">
          <div class="flex items-center gap-3">
            <img src="assets/stitch/landing/image_1.png" alt="Aditya Pandey pilot avatar" class="w-10 h-10 rounded-full object-cover border border-dark-primary">
            <div>
              <p class="font-display text-label-lg text-ice-white" data-design-text-token="label-lg">Welcome back, Aditya Pandey</p>
              <p class="font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">LVL 18 • BEST 20,653 • CLOUD SYNCED</p>
            </div>
          </div>
          <a href="../command-deck/CommandDeck.html" class="px-3.5 py-2 rounded bg-[#35D6D0] text-[#003E3B] font-label text-label-sm font-semibold">Launch Deck</a>
        </div>
      </div>

      <!-- Subtle Scroll Cue -->
      <a href="#galaxy-map" aria-label="Scroll to Interactive Galaxy Map" class="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 text-dark-primary/90 hover:text-dark-primary transition-colors">
        <span class="font-mono text-mono-sm tracking-widest uppercase" data-design-text-token="mono-sm">SCROLL</span>
        <svg class="w-4 h-4 animate-scroll-cue" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 5v14"></path>
          <path d="m19 12-7 7-7-7"></path>
        </svg>
      </a>
    </section>

    <!-- =================================================================== -->
    <!-- 2. INTERACTIVE GALAXY MAP — ENVIRONMENTAL PALETTE TRANSITIONS       -->
    <!-- =================================================================== -->
    <section id="galaxy-map" data-reveal class="world-env-earth relative py-20 lg:py-28 bg-[#050B16] text-ice-white overflow-hidden border-t border-[#263045]">
      <!-- Dynamic Environmental Radial Wash (updates on world selection) -->
      <div id="galaxy-env-wash" class="absolute inset-0 pointer-events-none transition-all duration-500" style="background: radial-gradient(70% 60% at 32% 50%, var(--env-glow), transparent 72%);" aria-hidden="true"></div>

      <div class="relative z-10 max-w-7xl mx-auto px-5 md:px-8">
        <div class="max-w-2xl mb-12">
          <p class="font-mono text-label-sm uppercase tracking-widest text-dark-primary mb-2" data-design-text-token="label-sm">INTERACTIVE GALAXY MAP</p>
          <h2 class="font-display text-display-md-mobile md:text-display-md tracking-tight text-ice-white" data-design-text-token="display-md">YOUR UNIVERSE. YOUR NEXT DESTINATION.</h2>
          <p class="mt-3 text-body-lg text-[#B5C4DB]" data-design-text-token="body-lg">Select any planetary sector to shift the atmospheric palette and preview its survival conditions.</p>
        </div>

        <!-- Asymmetric 60 / 40 Panoramic Map + Sector Selector -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <!-- Left 7 Cols: Panoramic Planetary Stage (5 pre-mounted local images for 0ms switching) -->
          <div data-reveal="scale" class="lg:col-span-7 w-full min-w-0 relative rounded-lg overflow-hidden border border-dark-outline-variant bg-dark-surface-dim aspect-[16/10] min-h-[300px]">
            <img data-world-img="earth" src="assets/stitch/worlds/image_1.png" alt="Earth Orbit planetary vista" loading="eager" decoding="async" class="absolute inset-0 w-full h-full object-cover transition-opacity duration-200 opacity-100">
            <img data-world-img="moon"  src="assets/stitch/worlds/image_2.png" alt="Moon Base planetary vista" loading="eager" decoding="async" class="absolute inset-0 w-full h-full object-cover transition-opacity duration-200 opacity-0 pointer-events-none">
            <img data-world-img="mars"  src="assets/stitch/worlds/image_3.png" alt="Mars Storm planetary vista" loading="eager" decoding="async" class="absolute inset-0 w-full h-full object-cover transition-opacity duration-200 opacity-0 pointer-events-none">
            <img data-world-img="cyber" src="assets/stitch/worlds/image_4.png" alt="Cyber Void planetary vista" loading="eager" decoding="async" class="absolute inset-0 w-full h-full object-cover transition-opacity duration-200 opacity-0 pointer-events-none">
            <img data-world-img="abyss" src="assets/stitch/worlds/image_5.png" alt="Abyss Ocean planetary vista" loading="eager" decoding="async" class="absolute inset-0 w-full h-full object-cover transition-opacity duration-200 opacity-0 pointer-events-none">
            <div class="absolute inset-0 bg-gradient-to-t from-dark-surface-dim via-dark-surface-dim/85 to-transparent"></div>

            <!-- Planetary Telemetry Overlay (bottom-left) -->
            <div class="absolute inset-x-0 bottom-0 p-5 md:p-8 bg-dark-surface-dim/75 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <div class="flex items-center gap-3 mb-2">
                  <span id="world-stage-badge" class="px-2.5 py-1 rounded-full bg-cosmic-teal/20 border border-dark-primary/50 font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">SECTOR 01 • UNLOCKED</span>
                  <span id="world-stage-diff" class="font-mono text-mono-sm text-solar-amber" data-design-text-token="mono-sm">DIFFICULTY: ENTRY</span>
                </div>
                <h3 id="world-stage-name" class="font-display text-headline-lg text-ice-white" data-design-text-token="headline-lg">EARTH ORBIT</h3>
                <p id="world-stage-desc" class="mt-1.5 max-w-md text-body-md text-ice-white" data-design-text-token="body-md">Calm cyan skies, curved Earth horizon, and your first taste of orbital debris and comet waves.</p>
              </div>
              <div class="shrink-0 font-mono text-mono-sm text-ice-white" data-design-text-token="mono-sm">
                <span id="world-stage-palette">PALETTE: DEEP BLUE &amp; CYAN</span>
              </div>
            </div>
          </div>

          <!-- Right 5 Cols: Typographic Destination List (No Identical Boxed Cards) -->
          <div data-reveal-stagger class="lg:col-span-5 divide-y divide-[#263045] border-y border-[#263045]" role="tablist" aria-label="Planetary destinations">
            <button type="button" role="tab" aria-selected="true" data-world-tab="earth" class="world-tab w-full text-left py-4 px-3 flex items-center justify-between gap-4 bg-[#111C30]/80 border-l-4 border-dark-primary transition-colors">
              <div>
                <span class="font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">01 / EARTH ORBIT</span>
                <p class="font-display text-headline-md text-ice-white" data-design-text-token="headline-md">Calm Cyan Horizon</p>
              </div>
              <span class="font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">Unlocked</span>
            </button>

            <button type="button" role="tab" aria-selected="false" data-world-tab="moon" class="world-tab w-full text-left py-4 px-3 flex items-center justify-between gap-4 hover:bg-[#111C30]/50 border-l-4 border-transparent transition-colors">
              <div>
                <span class="font-mono text-mono-sm text-[#B8C7DE]" data-design-text-token="mono-sm">02 / MOON BASE</span>
                <p class="font-display text-headline-md text-ice-white" data-design-text-token="headline-md">Silver Crater Belt</p>
              </div>
              <span class="font-mono text-mono-sm text-[#B8C7DE]" data-design-text-token="mono-sm">Unlocked</span>
            </button>

            <button type="button" role="tab" aria-selected="false" data-world-tab="mars" class="world-tab w-full text-left py-4 px-3 flex items-center justify-between gap-4 hover:bg-[#111C30]/50 border-l-4 border-transparent transition-colors">
              <div>
                <span class="font-mono text-mono-sm text-[#FF9966]" data-design-text-token="mono-sm">03 / MARS STORM</span>
                <p class="font-display text-headline-md text-ice-white" data-design-text-token="headline-md">Crimson Meteor Squall</p>
              </div>
              <span class="font-mono text-mono-sm text-[#FFBF69]" data-design-text-token="mono-sm">Stage Lv. 2</span>
            </button>

            <button type="button" role="tab" aria-selected="false" data-world-tab="cyber" class="world-tab w-full text-left py-4 px-3 flex items-center justify-between gap-4 hover:bg-[#111C30]/50 border-l-4 border-transparent transition-colors">
              <div>
                <span class="font-mono text-mono-sm text-[#CAB7FF]" data-design-text-token="mono-sm">04 / CYBER VOID</span>
                <p class="font-display text-headline-md text-ice-white" data-design-text-token="headline-md">Violet Plasma Grid</p>
              </div>
              <span class="font-mono text-mono-sm text-[#CAB7FF]" data-design-text-token="mono-sm">Stage Lv. 5</span>
            </button>

            <button type="button" role="tab" aria-selected="false" data-world-tab="abyss" class="world-tab w-full text-left py-4 px-3 flex items-center justify-between gap-4 hover:bg-[#111C30]/50 border-l-4 border-transparent transition-colors">
              <div>
                <span class="font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">05 / ABYSS OCEAN</span>
                <p class="font-display text-headline-md text-ice-white" data-design-text-token="headline-md">Bioluminescent Trench</p>
              </div>
              <span class="font-mono text-mono-sm text-[#8996AA]" data-design-text-token="mono-sm">Stage Lv. 8</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- 3. GAME MODES — DISTINCT VISUAL COMPOSITIONS (NO 4 IDENTICAL CARDS) -->
    <!-- =================================================================== -->
    <section id="game-modes" data-reveal class="py-20 lg:py-28 bg-light-surface dark:bg-dark-surface border-t border-light-outline-variant dark:border-dark-outline-variant">
      <div class="max-w-7xl mx-auto px-5 md:px-8 space-y-20">
        <div class="max-w-2xl">
          <p class="font-mono text-label-sm uppercase tracking-widest text-light-primary dark:text-dark-primary mb-2" data-design-text-token="label-sm">SURVIVAL FORMATS</p>
          <h2 class="font-display text-display-md-mobile md:text-display-md tracking-tight text-light-on-surface dark:text-dark-on-surface" data-design-text-token="display-md">CHOOSE YOUR WAY TO SURVIVE.</h2>
        </div>

        <!-- Mode A: CLASSIC SURVIVAL (Full-width feature with cleanly cropped gameplay_classic_lv1.png) -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div data-reveal="scale" class="motion-card lg:col-span-7 rounded-lg overflow-hidden bg-dark-surface-dim border border-light-outline-variant dark:border-dark-outline-variant">
            <img src="assets/stitch/landing/image_3.png" alt="Actual Classic Survival gameplay showing Level 1 Calm Sky, yellow stickman, PB Ghost, cyan comet, and 96% energy bar" class="w-full h-auto object-contain mx-auto">
          </div>
          <div data-reveal class="lg:col-span-5 space-y-4">
            <span class="inline-block font-mono text-mono-sm uppercase tracking-wider text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">01 / ENDLESS ESCALATION</span>
            <h3 class="font-display text-headline-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="headline-lg">CLASSIC SURVIVAL</h3>
            <p class="text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="body-lg">
              Begin in Calm Sky, collect coins and gems, and outlast escalating cosmic events as the atmosphere shifts from orbital dusk into full Meteor Shower. Race directly beside your translucent purple PB Ghost.
            </p>
            <div class="flex flex-wrap gap-4 pt-2 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface" data-design-text-token="mono-sm">
              <span>• PB Ghost Racing</span>
              <span>• Energy Management</span>
              <span>• Progressive Stages</span>
            </div>
          </div>
        </div>

        <!-- Mode B: TIME ATTACK (One Combined Mode: 120s Moderate & 60s Hard + Mars Meteor Shower) -->
        <div data-reveal="scale" class="relative rounded-lg overflow-hidden bg-[#180B08] text-ice-white border border-[#52271B] p-6 sm:p-10">
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div class="lg:col-span-5 space-y-5">
              <span class="inline-block font-mono text-mono-sm uppercase tracking-wider text-[#FFBF69]" data-design-text-token="mono-sm">02 / COMBINED TIMED EXPEDITION</span>
              <h3 class="font-display text-headline-lg text-ice-white" data-design-text-token="headline-lg">TIME ATTACK</h3>
              <p class="text-body-lg text-[#E6CFC7]" data-design-text-token="body-lg">
                One high-stakes countdown mode with two distinct intensity tiers. Bank maximum score before the clock hits zero.
              </p>

              <!-- Interactive 120s Moderate vs 60s Hard Selector -->
              <div class="flex flex-wrap gap-2" role="group" aria-label="Time Attack difficulty tiers">
                <button type="button" data-time-tier="120" class="time-tier-btn px-4 py-2 rounded bg-[#FFBF69] text-[#2A1405] font-mono text-mono-sm font-bold" data-design-text-token="mono-sm">
                  120 SECONDS — MODERATE
                </button>
                <button type="button" data-time-tier="60" class="time-tier-btn px-4 py-2 rounded border border-[#FF9966]/50 text-ice-white font-mono text-mono-sm hover:border-[#FFBF69]" data-design-text-token="mono-sm">
                  60 SECONDS — HARD
                </button>
              </div>

              <div class="border-l-2 border-[#FFBF69] pl-4">
                <p id="time-tier-title" class="font-display text-headline-md text-[#FFBF69]" data-design-text-token="headline-md">120s Moderate Mode — Exploratory Pace</p>
                <p id="time-tier-desc" class="mt-1 text-body-md text-[#E6CFC7]" data-design-text-token="body-md">Balanced meteor intervals and steady platform spawns let you explore routes, chain magnet pickups, and build rhythm.</p>
              </div>
            </div>

            <div class="motion-card lg:col-span-7 rounded-lg overflow-hidden bg-dark-surface-dim border border-[#52271B]">
              <img src="assets/stitch/landing/image_4.png" alt="Actual Time Attack Level 2 Meteor Shower gameplay showing crimson atmosphere, Magnet powerup, cyan platforms, and yellow stickman" class="w-full h-auto object-contain mx-auto">
            </div>
          </div>
        </div>

        <!-- Mode C & D: Asymmetric Editorial Split — CHALLENGE MODE (65%) + DAILY SEED (35%) -->
        <div data-reveal-stagger class="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div class="motion-card lg:col-span-7 rounded-lg bg-[#100B22] text-ice-white border border-[#3E2E6E] p-8 flex flex-col justify-between gap-6">
            <div class="space-y-3">
              <span class="font-mono text-mono-sm uppercase tracking-wider text-[#CAB7FF]" data-design-text-token="mono-sm">03 / TACTICAL TRIALS</span>
              <h3 class="font-display text-headline-lg text-ice-white" data-design-text-token="headline-lg">CHALLENGE MODE</h3>
              <p class="text-body-lg text-[#D5CEEE]" data-design-text-token="body-lg">
                Curated survival contracts with strict modifiers: zero-shield runs, low-gravity meteor barrages, and high-altitude platform chains that reward precision mastery with bonus XP.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-6 border-t border-[#3E2E6E] pt-5 font-mono text-mono-sm text-[#CAB7FF]" data-design-text-token="mono-sm">
              <span>• NO-SHIELD TRIAL</span>
              <span>• DOUBLE METEOR DENSITY</span>
              <span>• +250 XP BONUS</span>
            </div>
          </div>

          <div class="motion-card lg:col-span-5 rounded-lg bg-[#051B1E] text-ice-white border border-[#1E565C] p-8 flex flex-col justify-between gap-6">
            <div class="space-y-3">
              <span class="font-mono text-mono-sm uppercase tracking-wider text-dark-primary" data-design-text-token="mono-sm">04 / SYNCHRONIZED UNIVERSE</span>
              <h3 class="font-display text-headline-lg text-ice-white" data-design-text-token="headline-lg">DAILY SEED</h3>
              <p class="text-body-md text-[#C3E5E7]" data-design-text-token="body-md">
                Every pilot faces the exact same obstacle sequence, comet timing, and gem spawns for 24 hours. Pure skill on a level playing field.
              </p>
            </div>
            <div class="border-t border-[#1E565C] pt-5 flex items-center justify-between">
              <span class="font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">24-HOUR SHARED RUN</span>
              <span class="font-mono text-mono-sm text-[#FFBF69]" data-design-text-token="mono-sm">GLOBAL SYNC</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- 4. GAMEPLAY SHOWCASE — EXPERIENCE THE SURVIVAL                      -->
    <!-- =================================================================== -->
    <section id="gameplay" data-reveal class="py-20 lg:py-28 bg-dark-surface-dim text-ice-white border-t border-[#263045]">
      <div class="max-w-7xl mx-auto px-5 md:px-8 space-y-10">
        <div class="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <h2 class="font-display text-display-md-mobile md:text-display-md tracking-tight text-ice-white" data-design-text-token="display-md">EXPERIENCE THE SURVIVAL.</h2>
          </div>

          <!-- Interactive Capture Switcher -->
          <div class="flex flex-wrap gap-2" role="tablist" aria-label="Gameplay screenshot selector">
            <button type="button" role="tab" aria-selected="true" data-capture-tab="0" class="capture-tab px-3.5 py-2 rounded bg-[#35D6D0] text-[#003E3B] font-mono text-mono-sm font-bold" data-design-text-token="mono-sm">Classic Survival</button>
            <button type="button" role="tab" aria-selected="false" data-capture-tab="1" class="capture-tab px-3.5 py-2 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm hover:border-dark-primary" data-design-text-token="mono-sm">Time Attack</button>
            <button type="button" role="tab" aria-selected="false" data-capture-tab="2" class="capture-tab px-3.5 py-2 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm hover:border-dark-primary" data-design-text-token="mono-sm">Magnet Powerup</button>
            <button type="button" role="tab" aria-selected="false" data-capture-tab="3" class="capture-tab px-3.5 py-2 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm hover:border-dark-primary" data-design-text-token="mono-sm">PB Ghost Duel</button>
          </div>
        </div>

        <!-- Large Cinema Frame preserving 100% original aspect ratio & HUD -->
        <div data-reveal="scale" class="rounded-lg overflow-hidden bg-[#050B16] border border-[#263045]">
          <img id="gameplay-capture-img" src="assets/stitch/landing/image_3.png" alt="Shooting Sky Classic Survival Level 1 Calm Sky gameplay" class="w-full h-auto max-h-[680px] object-contain mx-auto transition-opacity duration-300">
        </div>

        <!-- Clean Game-Focused Caption Below Frame -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[#263045] pt-6">
          <p id="capture-title" class="font-display text-headline-md text-ice-white" data-design-text-token="headline-md">CLASSIC SURVIVAL</p>
          <p id="capture-caption" class="text-body-md text-[#C9D6EA]" data-design-text-token="body-md">Survive the cosmic hazards and push your record further.</p>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- 5. CHARACTER SHOWCASE — ONE SURVIVOR. COUNTLESS CHALLENGES.         -->
    <!-- =================================================================== -->
    <section id="character" data-reveal class="py-20 lg:py-28 bg-light-surface dark:bg-dark-surface border-t border-light-outline-variant dark:border-dark-outline-variant">
      <div class="max-w-7xl mx-auto px-5 md:px-8 space-y-10">
        <div class="max-w-2xl">
          <p class="font-mono text-label-sm uppercase tracking-widest text-light-primary dark:text-dark-primary mb-2" data-design-text-token="label-sm">THE PLAYABLE SURVIVOR</p>
          <h2 class="font-display text-display-md-mobile md:text-display-md tracking-tight text-light-on-surface dark:text-dark-on-surface" data-design-text-token="display-md">ONE SURVIVOR. COUNTLESS CHALLENGES.</h2>
          <p class="mt-3 text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="body-lg">
            Every millisecond counts. Switch states below to inspect how your glowing yellow stickman moves across shifting planetary horizons.
          </p>
        </div>

        <!-- Large Atmospheric Stage + State Rail (NOT 5 small boxed cards) -->
        <div data-reveal="scale" class="rounded-lg overflow-hidden bg-[#050C1B] text-ice-white border border-[#263045]">
          <div class="grid grid-cols-1 lg:grid-cols-12 items-center">
            <!-- Left 7 Cols: Animated Stickman Horizon Stage -->
            <div class="lg:col-span-7 relative min-h-[340px] flex items-center justify-center p-8 bg-gradient-to-b from-[#07152E] to-dark-surface-dim">
              <svg id="stickman-stage-svg" class="w-full max-w-[440px] h-auto" viewBox="0 0 400 260" fill="none" aria-label="Interactive Shooting Sky stickman movement state">
                <!-- Horizon Grid -->
                <line x1="20" y1="215" x2="380" y2="215" stroke="#5DF3EC" stroke-width="2.5"></line>
                <line x1="50" y1="230" x2="350" y2="230" stroke="#35D6D0" stroke-width="1" stroke-opacity="0.4"></line>
                <circle cx="200" cy="135" r="76" fill="#FFE04B" fill-opacity="0.10"></circle>

                <!-- Pose 0: IDLE -->
                <g id="pose-idle">
                  <circle cx="200" cy="86" r="16" fill="#FFE04B" stroke="#FFF6B3" stroke-width="2.5"></circle>
                  <line x1="200" y1="102" x2="200" y2="162" stroke="#FFE04B" stroke-width="7" stroke-linecap="round"></line>
                  <path d="M200,118 L174,142" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M200,118 L226,142" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M200,162 L182,212" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round"></path>
                  <path d="M200,162 L218,212" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round"></path>
                </g>

                <!-- Pose 1: RUNNING -->
                <g id="pose-run" hidden class="animate-run-bob">
                  <circle cx="212" cy="88" r="16" fill="#FFE04B" stroke="#FFF6B3" stroke-width="2.5"></circle>
                  <line x1="208" y1="104" x2="192" y2="160" stroke="#FFE04B" stroke-width="7" stroke-linecap="round"></line>
                  <path d="M202,118 L234,132" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M202,118 L168,136" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M192,160 L228,186 L216,212" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"></path>
                  <path d="M192,160 L154,196 L142,208" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"></path>
                  <line x1="104" y1="140" x2="146" y2="140" stroke="#5DF3EC" stroke-width="2" stroke-linecap="round"></line>
                  <line x1="92" y1="168" x2="132" y2="168" stroke="#5DF3EC" stroke-width="1.5" stroke-linecap="round"></line>
                </g>

                <!-- Pose 2: JUMPING -->
                <g id="pose-jump" hidden class="animate-jump-arc">
                  <circle cx="200" cy="64" r="16" fill="#FFE04B" stroke="#FFF6B3" stroke-width="2.5"></circle>
                  <line x1="200" y1="80" x2="196" y2="132" stroke="#FFE04B" stroke-width="7" stroke-linecap="round"></line>
                  <path d="M199,94 L168,74" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M199,94 L232,74" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M196,132 L172,158 L164,174" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"></path>
                  <path d="M196,132 L224,154 L236,166" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"></path>
                </g>

                <!-- Pose 3: CROUCHING -->
                <g id="pose-crouch" hidden>
                  <circle cx="204" cy="134" r="16" fill="#FFE04B" stroke="#FFF6B3" stroke-width="2.5"></circle>
                  <line x1="202" y1="150" x2="190" y2="182" stroke="#FFE04B" stroke-width="7" stroke-linecap="round"></line>
                  <path d="M198,158 L226,174" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M190,182 L222,196 L216,213" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"></path>
                  <path d="M190,182 L168,198 L178,213" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"></path>
                  <!-- Overhead Comet Grazing -->
                  <line x1="110" y1="98" x2="290" y2="98" stroke="#FF7847" stroke-width="3" stroke-dasharray="10 6" stroke-linecap="round"></line>
                </g>

                <!-- Pose 4: FLOATING (Zero-G / Magnet) -->
                <g id="pose-float" hidden class="animate-stickman-float">
                  <circle cx="200" cy="88" r="16" fill="#FFE04B" stroke="#FFF6B3" stroke-width="2.5"></circle>
                  <line x1="200" y1="104" x2="196" y2="156" stroke="#FFE04B" stroke-width="7" stroke-linecap="round"></line>
                  <path d="M199,118 L166,128" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M199,118 L234,112" stroke="#FFE04B" stroke-width="6" stroke-linecap="round"></path>
                  <path d="M196,156 L176,192" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round"></path>
                  <path d="M196,156 L220,188" stroke="#FFE04B" stroke-width="6.5" stroke-linecap="round"></path>
                  <circle cx="200" cy="130" r="68" stroke="#5DF3EC" stroke-width="2" stroke-dasharray="6 6"></circle>
                </g>
              </svg>
            </div>

            <!-- Right 5 Cols: Movement State Selector & Description -->
            <div class="lg:col-span-5 p-6 sm:p-8 space-y-6 border-t lg:border-t-0 lg:border-l border-[#263045]">
              <div class="flex flex-wrap gap-2" role="tablist" aria-label="Stickman movement states">
                <button type="button" role="tab" aria-selected="true" data-pose-tab="0" class="pose-tab px-3 py-1.5 rounded bg-[#FFE04B] text-[#1A1400] font-mono text-mono-sm font-bold" data-design-text-token="mono-sm">Idle</button>
                <button type="button" role="tab" aria-selected="false" data-pose-tab="1" class="pose-tab px-3 py-1.5 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm" data-design-text-token="mono-sm">Running</button>
                <button type="button" role="tab" aria-selected="false" data-pose-tab="2" class="pose-tab px-3 py-1.5 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm" data-design-text-token="mono-sm">Jumping</button>
                <button type="button" role="tab" aria-selected="false" data-pose-tab="3" class="pose-tab px-3 py-1.5 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm" data-design-text-token="mono-sm">Crouching</button>
                <button type="button" role="tab" aria-selected="false" data-pose-tab="4" class="pose-tab px-3 py-1.5 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm" data-design-text-token="mono-sm">Floating</button>
              </div>

              <div>
                <h3 id="pose-title" class="font-display text-headline-lg text-[#FFE04B]" data-design-text-token="headline-lg">Ready Stance (Idle)</h3>
                <p id="pose-desc" class="mt-2 text-body-md text-[#C9D6EA]" data-design-text-token="body-md">Grounded on the glowing cyan horizon grid, scanning the upper atmosphere for incoming comets and platform drops.</p>
              </div>

              <div class="border-t border-[#263045] pt-4 flex items-center justify-between font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">
                <span id="pose-input">INPUT: READY / NEUTRAL</span>
                <span>HITBOX: PRECISION</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- 6. PLAYER PROFILE & LEADERBOARDS — LEGACY & RIVALRY                 -->
    <!-- =================================================================== -->
    <section id="legacy" data-reveal class="py-20 lg:py-28 bg-light-surface-container-low dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant">
      <div class="max-w-7xl mx-auto px-5 md:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">

        <!-- Left 5 Cols: Pilot Dossier (Aditya Pandey / Anjali Pandey) -->
        <div class="lg:col-span-5 space-y-6">
          <div>
            <p class="font-mono text-label-sm uppercase tracking-widest text-light-primary dark:text-dark-primary mb-2" data-design-text-token="label-sm">FIREBASE CLOUD PROFILE (ILLUSTRATIVE)</p>
            <h2 class="font-display text-display-md-mobile md:text-display-md tracking-tight text-light-on-surface dark:text-dark-on-surface" data-design-text-token="display-md">EVERY RUN BUILDS YOUR LEGACY.</h2>
          </div>

          <div class="flex gap-2">
            <button type="button" data-pilot-tab="aditya" class="pilot-tab px-3.5 py-1.5 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm font-semibold" data-design-text-token="label-sm">Aditya Pandey</button>
            <button type="button" data-pilot-tab="anjali" class="pilot-tab px-3.5 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Anjali Pandey</button>
          </div>

          <div class="rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant p-6 space-y-5">
            <div class="flex items-center gap-4">
              <img id="pilot-avatar" src="assets/stitch/landing/image_1.png" alt="Pilot avatar" class="w-14 h-14 rounded-full object-cover border-2 border-dark-primary">
              <div>
                <h3 id="pilot-name" class="font-display text-headline-md text-light-on-surface dark:text-dark-on-surface" data-design-text-token="headline-md">Aditya Pandey</h3>
                <p id="pilot-id" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">FRIEND ID: ADITYA-4092 • LVL 18</p>
              </div>
            </div>

            <!-- XP Progress Bar -->
            <div class="space-y-1.5">
              <div class="flex justify-between font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="mono-sm">
                <span>SEASON XP</span>
                <span id="pilot-xp">14,280 / 16,000 XP</span>
              </div>
              <div class="h-2.5 w-full rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden">
                <div id="pilot-xp-bar" class="h-full rounded-full bg-dark-primary-container transition-all duration-500" style="width: 89%;"></div>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-4 border-t border-light-outline-variant dark:border-dark-outline-variant pt-4">
              <div>
                <p class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="mono-sm">BEST SCORE</p>
                <p id="pilot-best" class="font-mono text-mono-lg text-light-on-surface dark:text-dark-on-surface font-bold" data-design-text-token="mono-lg">20,653</p>
              </div>
              <div>
                <p class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="mono-sm">COINS</p>
                <p id="pilot-coins" class="font-mono text-mono-lg text-solar-amber font-bold" data-design-text-token="mono-lg">4,850</p>
              </div>
              <div>
                <p class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="mono-sm">RUNS</p>
                <p id="pilot-runs" class="font-mono text-mono-lg text-light-on-surface dark:text-dark-on-surface font-bold" data-design-text-token="mono-lg">142</p>
              </div>
            </div>
          </div>
        </div>

        <!-- Right 7 Cols: Mode-Separated Leaderboards -->
        <div class="lg:col-span-7 space-y-6">
          <div>
            <p class="font-mono text-label-sm uppercase tracking-widest text-light-primary dark:text-dark-primary mb-2" data-design-text-token="label-sm">COMPETITIVE STANDINGS</p>
            <h2 class="font-display text-display-md-mobile md:text-display-md tracking-tight text-light-on-surface dark:text-dark-on-surface" data-design-text-token="display-md">YOUR NEXT RIVAL COULD BE A FRIEND.</h2>
          </div>

          <!-- Mode Tabs + Global / Friends Toggle -->
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap gap-1.5" role="tablist" aria-label="Leaderboard mode">
              <button type="button" role="tab" aria-selected="true" data-lb-mode="classic" class="lb-mode-tab px-3 py-1.5 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm font-semibold" data-design-text-token="label-sm">Classic</button>
              <button type="button" role="tab" aria-selected="false" data-lb-mode="time" class="lb-mode-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Time Attack</button>
              <button type="button" role="tab" aria-selected="false" data-lb-mode="challenge" class="lb-mode-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Challenge</button>
              <button type="button" role="tab" aria-selected="false" data-lb-mode="daily" class="lb-mode-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Daily Seed</button>
            </div>

            <div class="flex gap-1.5">
              <button type="button" data-lb-scope="global" class="lb-scope-tab px-3 py-1.5 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-mono text-mono-sm font-bold" data-design-text-token="mono-sm">Global Top 20</button>
              <button type="button" data-lb-scope="friends" class="lb-scope-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-mono-sm" data-design-text-token="mono-sm">Friends</button>
            </div>
          </div>

          <!-- Leaderboard Rows -->
          <div id="leaderboard-list" class="rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            <!-- Populated by JS with Aditya Pandey, Anjali Pandey, Rahul Sharma, Priya Verma, Arjun Singh -->
          </div>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- 7. ARMORY, MISSIONS & CONTROLS                                      -->
    <!-- =================================================================== -->
    <section id="armory" data-reveal class="py-20 lg:py-28 bg-light-surface dark:bg-dark-surface border-t border-light-outline-variant dark:border-dark-outline-variant">
      <div class="max-w-7xl mx-auto px-5 md:px-8 space-y-20">

        <!-- Armory Showcase (Visual Stage + Unlock States) -->
        <div class="space-y-8">
          <div class="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p class="font-mono text-label-sm uppercase tracking-widest text-light-primary dark:text-dark-primary mb-2" data-design-text-token="label-sm">COSMIC ARMORY</p>
              <h2 class="font-display text-display-md-mobile md:text-display-md tracking-tight text-light-on-surface dark:text-dark-on-surface" data-design-text-token="display-md">EQUIP FOR DEEP SPACE.</h2>
            </div>
            <div class="flex flex-wrap gap-2" role="tablist" aria-label="Armory categories">
              <button type="button" role="tab" aria-selected="true" data-armory-tab="skins" class="armory-tab px-3 py-1.5 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm font-semibold" data-design-text-token="label-sm">Character Skins</button>
              <button type="button" role="tab" aria-selected="false" data-armory-tab="rockets" class="armory-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Rockets</button>
              <button type="button" role="tab" aria-selected="false" data-armory-tab="trails" class="armory-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Trails</button>
              <button type="button" role="tab" aria-selected="false" data-armory-tab="shields" class="armory-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Shields</button>
              <button type="button" role="tab" aria-selected="false" data-armory-tab="abilities" class="armory-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm" data-design-text-token="label-sm">Special Abilities</button>
            </div>
          </div>

          <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-lg bg-[#050C1B] text-ice-white border border-[#263045] p-6 sm:p-8">
            <div class="lg:col-span-5 flex flex-col items-center justify-center py-6 border-b lg:border-b-0 lg:border-r border-[#263045]">
              <div id="armory-visual" class="w-40 h-40 rounded-full bg-[#0A1830] border border-[#35D6D0]/40 flex items-center justify-center">
                <svg class="w-24 h-24" viewBox="0 0 100 100" fill="none" aria-hidden="true">
                  <circle cx="50" cy="24" r="11" fill="#FFE04B"></circle>
                  <line x1="50" y1="35" x2="50" y2="66" stroke="#FFE04B" stroke-width="5" stroke-linecap="round"></line>
                  <path d="M50,45 L32,58 M50,45 L68,58 M50,66 L36,88 M50,66 L64,88" stroke="#FFE04B" stroke-width="5" stroke-linecap="round"></path>
                </svg>
              </div>
              <p id="armory-preview-title" class="mt-4 font-display text-headline-md text-ice-white" data-design-text-token="headline-md">Solar Yellow (Default)</p>
              <p id="armory-preview-status" class="font-mono text-mono-sm text-dark-primary" data-design-text-token="mono-sm">EQUIPPED • SIGNATURE GLOW</p>
            </div>
            <div id="armory-items" class="lg:col-span-7 divide-y divide-[#263045]">
              <!-- Populated by JS -->
            </div>
          </div>
        </div>

        <!-- Missions & 7 Achievement Badges -->
        <div class="space-y-8">
          <div class="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p class="font-mono text-label-sm uppercase tracking-widest text-light-primary dark:text-dark-primary mb-2" data-design-text-token="label-sm">MISSIONS &amp; ACHIEVEMENT BADGES</p>
              <h2 class="font-display text-headline-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="headline-lg">SEVEN BADGES OF SURVIVAL</h2>
            </div>
            <p class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="mono-sm">DAILY MISSIONS • WEEKLY MISSIONS • XP REWARDS</p>
          </div>

          <div data-reveal-stagger class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <div class="motion-card rounded-md border border-dark-primary/50 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-center">
              <p class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">UNLOCKED</p>
              <p class="mt-1 font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">First Orbit</p>
            </div>
            <div class="motion-card rounded-md border border-dark-primary/50 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-center">
              <p class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">UNLOCKED</p>
              <p class="mt-1 font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">Meteor Dodger</p>
            </div>
            <div class="motion-card rounded-md border border-dark-primary/50 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-center">
              <p class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">UNLOCKED</p>
              <p class="mt-1 font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">Coin Collector</p>
            </div>
            <div class="motion-card rounded-md border border-dark-primary/50 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-center">
              <p class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">UNLOCKED</p>
              <p class="mt-1 font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">Storm Survivor</p>
            </div>
            <div class="motion-card rounded-md border border-dark-primary/50 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-center">
              <p class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">UNLOCKED</p>
              <p class="mt-1 font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">Ghost Chaser</p>
            </div>
            <div class="motion-card rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-center">
              <p class="font-mono text-mono-sm text-solar-amber" data-design-text-token="mono-sm">60s HARD</p>
              <p class="mt-1 font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">Time Master</p>
            </div>
            <div class="motion-card rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-center">
              <p class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="mono-sm">LOCKED</p>
              <p class="mt-1 font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">Cosmic Legend</p>
            </div>
          </div>
        </div>

        <!-- Clean Instructional Controls Section -->
        <div id="controls" class="border-t border-light-outline-variant dark:border-dark-outline-variant pt-14 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div class="lg:col-span-4 space-y-2">
            <p class="font-mono text-label-sm uppercase tracking-widest text-light-primary dark:text-dark-primary" data-design-text-token="label-sm">FLIGHT MANUAL</p>
            <h2 class="font-display text-headline-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="headline-lg">HOW TO PLAY</h2>
            <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="body-md">
              Tight keyboard and touch controls built for instant arcade response.
            </p>
          </div>
          <div data-reveal-stagger class="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-5 font-body">
            <div class="border-b border-light-outline-variant dark:border-dark-outline-variant pb-3 flex justify-between gap-4">
              <span class="text-body-md text-light-on-surface dark:text-dark-on-surface" data-design-text-token="body-md">Move Left / Right</span>
              <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">A / D or ← / →</span>
            </div>
            <div class="border-b border-light-outline-variant dark:border-dark-outline-variant pb-3 flex justify-between gap-4">
              <span class="text-body-md text-light-on-surface dark:text-dark-on-surface" data-design-text-token="body-md">Jump / Platform Vault</span>
              <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">W / ↑ / SPACE</span>
            </div>
            <div class="border-b border-light-outline-variant dark:border-dark-outline-variant pb-3 flex justify-between gap-4">
              <span class="text-body-md text-light-on-surface dark:text-dark-on-surface" data-design-text-token="body-md">Crouch Under Comets</span>
              <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary" data-design-text-token="mono-sm">S / ↓</span>
            </div>
            <div class="border-b border-light-outline-variant dark:border-dark-outline-variant pb-3 flex justify-between gap-4">
              <span class="text-body-md text-light-on-surface dark:text-dark-on-surface" data-design-text-token="body-md">Energy, Coins &amp; Magnets</span>
              <span class="font-mono text-mono-sm text-solar-amber" data-design-text-token="mono-sm">KEEP ENERGY &gt; 0%</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- 8. FINAL LAUNCH — THE COSMOS IS WAITING.                            -->
    <!-- =================================================================== -->
    <section data-reveal class="relative py-24 lg:py-32 bg-dark-surface-dim text-ice-white overflow-hidden border-t border-[#263045]">
      <div class="absolute inset-0 earth-horizon-glow animate-horizon pointer-events-none" aria-hidden="true"></div>
      <div class="relative z-10 max-w-4xl mx-auto px-5 md:px-8 text-center space-y-6">
        <p class="font-mono text-label-sm uppercase tracking-widest text-dark-primary" data-design-text-token="label-sm">READY FOR LAUNCH</p>
        <h2 class="font-display text-display-lg-mobile md:text-display-lg tracking-tight text-ice-white" data-design-text-token="display-lg">THE COSMOS IS WAITING.</h2>
        <p class="max-w-xl mx-auto text-body-lg text-[#C9D6EA]" data-design-text-token="body-lg">
          Step onto the glowing cyan horizon, outrun the meteor shower, and carve your name across the Shooting Sky leaderboards.
        </p>
        <div class="pt-2">
          <button type="button" data-auth-cta class="motion-cta inline-flex items-center gap-3 px-7 py-4 rounded bg-[#35D6D0] text-[#003E3B] font-label text-label-lg font-semibold hover:bg-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary">
            <span data-design-text-token="label-lg">CONTINUE WITH GOOGLE</span>
          </button>
        </div>
      </div>
    </section>
  </main>

  <!-- FOOTER -->
  <footer class="border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface py-10">
    <div class="max-w-7xl mx-auto px-5 md:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
      <p class="font-display text-label-lg text-light-on-surface dark:text-dark-on-surface" data-design-text-token="label-lg">SHOOTING SKY</p>
      <p class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" data-design-text-token="mono-sm">HTML5 CANVAS • FIREBASE AUTH • CLOUD FIRESTORE</p>
    </div>
  </footer>

`;
