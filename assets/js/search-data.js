// get the ninja-keys element
const ninja = document.querySelector('ninja-keys');

// add the home and posts menu items
ninja.data = [{
    id: "nav-about",
    title: "about",
    section: "Navigation",
    handler: () => {
      window.location.href = "/";
    },
  },{id: "nav-publications",
          title: "publications",
          description: "Peer-reviewed papers in EMNLP (2025, 2026) and the Amazon Nova AI Challenge Proceedings.",
          section: "Navigation",
          handler: () => {
            window.location.href = "/publications/";
          },
        },{id: "nav-projects",
          title: "projects",
          description: "Selected AI systems, LLM serving, and empirical evaluation engineering work.",
          section: "Navigation",
          handler: () => {
            window.location.href = "/projects/";
          },
        },{id: "nav-cv",
          title: "CV",
          description: "PDF version available via the download button above.",
          section: "Navigation",
          handler: () => {
            window.location.href = "/cv/";
          },
        },{id: "post-google-gemini-updates-flash-1-5-gemma-2-and-project-astra",
        
          title: 'Google Gemini updates: Flash 1.5, Gemma 2 and Project Astra <svg width="1.2rem" height="1.2rem" top=".5rem" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg"><path d="M17 13.5v6H5v-12h6m3-3h6v6m0-6-9 9" class="icon_svg-stroke" stroke="#999" stroke-width="1.5" fill="none" fill-rule="evenodd" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
        
        description: "We’re sharing updates across our Gemini family of models and a glimpse of Project Astra, our vision for the future of AI assistants.",
        section: "Posts",
        handler: () => {
          
            window.open("https://blog.google/technology/ai/google-gemini-update-flash-ai-assistant-io-2024/", "_blank");
          
        },
      },{id: "post-displaying-external-posts-on-your-al-folio-blog",
        
          title: 'Displaying External Posts on Your al-folio Blog <svg width="1.2rem" height="1.2rem" top=".5rem" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg"><path d="M17 13.5v6H5v-12h6m3-3h6v6m0-6-9 9" class="icon_svg-stroke" stroke="#999" stroke-width="1.5" fill="none" fill-rule="evenodd" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
        
        description: "",
        section: "Posts",
        handler: () => {
          
            window.open("https://medium.com/@al-folio/displaying-external-posts-on-your-al-folio-blog-b60a1d241a0a?source=rss-17feae71c3c4------2", "_blank");
          
        },
      },{id: "news-wrapped-up-the-amazon-nova-ai-challenge-with-virginia-tech-s-hokietokie-team-after-8-months-collaborating-with-amazon-agi-science",
          title: 'Wrapped up the Amazon Nova AI Challenge with Virginia Tech’s HokieTokie team, after...',
          description: "",
          section: "News",},{id: "news-our-paper-data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation-is-published-in-the-1st-proceedings-of-the-amazon-nova-ai-challenge-trusted-ai-2025",
          title: 'Our paper Data is All You Need (Almost): Iterative Synthetic Instruction Tuning for...',
          description: "",
          section: "News",},{id: "news-paper-retracing-the-past-llms-emit-training-data-when-they-get-lost-accepted-at-emnlp-2025-main-conference",
          title: 'Paper Retracing the Past: LLMs Emit Training Data When They Get Lost accepted...',
          description: "",
          section: "News",},{id: "news-heading-to-the-university-of-maryland-for-an-m-s-in-computer-science-incoming-fall-2026-with-a-focus-on-data-centric-ai",
          title: 'Heading to the University of Maryland for an M.S. in Computer Science (incoming...',
          description: "",
          section: "News",},{id: "news-graduated-from-virginia-tech-with-a-b-s-in-computer-science",
          title: 'Graduated from Virginia Tech with a B.S. in Computer Science.',
          description: "",
          section: "News",},{id: "news-new-preprint-can-generalist-agents-automate-data-curation-curation-bench-a-benchmark-for-agentic-data-curation-is-on-arxiv",
          title: 'New preprint: Can Generalist Agents Automate Data Curation? (Curation-Bench), a benchmark for agentic...',
          description: "",
          section: "News",},{id: "news-paper-can-generalist-agents-automate-data-curation-curation-bench-accepted-at-emnlp-2026-main-conference",
          title: 'Paper Can Generalist Agents Automate Data Curation? (Curation-Bench) accepted at EMNLP 2026 Main...',
          description: "",
          section: "News",},{id: "news-joining-amd-as-an-ai-agentic-ml-system-co-op-for-spring-summer-2027",
          title: 'Joining AMD as an AI Agentic/ML System Co-op for Spring/Summer 2027.',
          description: "",
          section: "News",},{
        id: 'social-email',
        title: 'email',
        section: 'Socials',
        handler: () => {
          window.open("mailto:%61%64%61%6D%74%72%75%6F%6E%67%6E%67%75%79%65%6E@%67%6D%61%69%6C.%63%6F%6D", "_blank");
        },
      },{
        id: 'social-scholar',
        title: 'Google Scholar',
        section: 'Socials',
        handler: () => {
          window.open("https://scholar.google.com/citations?user=YHndY6MAAAAJ", "_blank");
        },
      },{
        id: 'social-github',
        title: 'GitHub',
        section: 'Socials',
        handler: () => {
          window.open("https://github.com/adamtrnguyen", "_blank");
        },
      },{
        id: 'social-linkedin',
        title: 'LinkedIn',
        section: 'Socials',
        handler: () => {
          window.open("https://www.linkedin.com/in/adamtrnguyen", "_blank");
        },
      },{
        id: 'social-x',
        title: 'X',
        section: 'Socials',
        handler: () => {
          window.open("https://twitter.com/adamtrnguyen", "_blank");
        },
      },{
        id: 'social-rss',
        title: 'RSS Feed',
        section: 'Socials',
        handler: () => {
          window.open("/feed.xml", "_blank");
        },
      },{
      id: 'light-theme',
      title: 'Change theme to light',
      description: 'Change the theme of the site to Light',
      section: 'Theme',
      handler: () => {
        setThemeSetting("light");
      },
    },
    {
      id: 'dark-theme',
      title: 'Change theme to dark',
      description: 'Change the theme of the site to Dark',
      section: 'Theme',
      handler: () => {
        setThemeSetting("dark");
      },
    },
    {
      id: 'system-theme',
      title: 'Use system default theme',
      description: 'Change the theme of the site to System Default',
      section: 'Theme',
      handler: () => {
        setThemeSetting("system");
      },
    },];
