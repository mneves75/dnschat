const englishMessages = {
  title: "DNSChat | AI over DNS, without false promises",
  description:
    "DNSChat sends short prompts through DNS TXT queries, with no account, API key, or tracking. DNS is observable infrastructure.",
  skip: "Skip to content",
  navLabel: "Main navigation",
  languageLabel: "Language",
  navProduct: "Product",
  navHow: "How it works",
  navVideos: "Videos",
  navPrivacy: "Privacy",
  heroTitle: "AI over DNS, with no account and no false promises.",
  heroLede:
    "Send short prompts as DNS TXT queries and receive responses in the app. No API key, no tracking SDK, and encrypted local history.",
  watchDemo: "Watch the demo",
  viewSource: "View source",
  heroTruth:
    "Important: DNS is observable infrastructure. The selected service or network may observe, retain, or alter queries and responses. Never send secrets or personal data.",
  heroImageAlt:
    "Abstract signal flowing through a network and returning as a response",
  heroCaption:
    "A short message travels over DNS; the response returns as a TXT record.",
  productTitle: "Designed for one simple job.",
  productIntro:
    "DNSChat keeps the experience small: write, send, inspect the route, and keep history on your device.",
  principleOneTitle: "No account",
  principleOneBody:
    "Open the app and start. No profile or sign-in is required.",
  principleTwoTitle: "No API key",
  principleTwoBody:
    "The query uses the DNS transport already configured by the product.",
  principleThreeTitle: "Encrypted local history",
  principleThreeBody:
    "Conversations saved on the device are protected with encryption.",
  principleFourTitle: "No tracking",
  principleFourBody: "The app includes no analytics or advertising SDK.",
  howTitle: "Three steps, with a visible trust boundary.",
  stepOneTitle: "Write a short message",
  stepOneBody: "The app validates its length and prepares a DNS TXT query.",
  stepTwoTitle: "Send through the selected resolver",
  stepTwoBody:
    "The message leaves the device and crosses observable, unauthenticated DNS infrastructure.",
  stepThreeTitle: "Read and save the response",
  stepThreeBody:
    "The TXT response appears in the conversation and can remain in encrypted local history.",
  videosTitle: "A quick overview and a complete walkthrough.",
  videosIntro:
    "The videos use demonstration interfaces and sound effects only; they contain no real profiles or personal data.",
  launchTitle: "Launch film",
  launchBody:
    "The product promise, message path, and privacy limit in thirty seconds.",
  tutorialTitle: "Product tutorial",
  tutorialBody:
    "Setup, new conversation, send, response, history, logs, and responsible use.",
  videoFallback:
    "Your browser cannot play this video. Download the MP4 using the link below.",
  transcriptLabel: "Video description",
  launchTranscript:
    "Animation without narration: a short message leaves DNSChat, travels along a DNS route, returns as a TXT response, and ends with a warning that DNS is observable.",
  tutorialTranscript:
    "Animated tutorial without narration: opens Settings, chooses a resolver, creates a conversation, sends a sample message, receives a response, and checks history and logs before the safety notice.",
  downloadVideo: "Download MP4",
  privacyTitle: "Local encryption does not make DNS private.",
  privacyBody:
    "History stored by the app is encrypted on the device. During transmission, however, the content passes through the selected DNS service and network infrastructure. Those operators may observe, retain, or alter queries and responses under practices DNSChat does not control.",
  safeUseTitle: "Use it safely",
  safeUseOne: "Never send passwords, tokens, or keys.",
  safeUseTwo: "Never send personal, medical, or financial data.",
  safeUseThree:
    "Treat queries and responses as observable; responses are not authenticated.",
  sourceTitle: "Inspect the decisions, limits, and implementation.",
  openGitHub: "Open on GitHub",
  footerCopy: "DNSChat. No account. No tracking. DNS remains observable.",
  backTop: "Back to top",
  brandLabel: "DNSChat, home",
};

const description = document.querySelector('meta[name="description"]');
const languageButtons = document.querySelectorAll("[data-language]");
const i18nElements = document.querySelectorAll("[data-i18n]");
const i18nAriaLabelElements = document.querySelectorAll(
  "[data-i18n-aria-label]",
);
const i18nAltElements = document.querySelectorAll("[data-i18n-alt]");
const videoElements = document.querySelectorAll("video");

// Videos whose captions the visitor turned off. This script always leaves one
// track showing, so only the visitor's own choice can leave none.
const captionsOff = new WeakSet();
videoElements.forEach((video) => {
  video.textTracks.addEventListener("change", () => {
    const showing = [...video.textTracks].some(
      ({ mode }) => mode === "showing",
    );
    captionsOff[showing ? "delete" : "add"](video);
  });
});

const syncCaptionTracks = (language) => {
  videoElements.forEach((video) => {
    const tracks = [...video.querySelectorAll('track[kind="captions"]')];
    const hiddenByVisitor = captionsOff.has(video);
    tracks.forEach((track) => {
      const trackLanguage = track.getAttribute("srclang") || track.srclang;
      const isSelected = trackLanguage === language;
      track.default = isSelected;

      if (track.track) {
        track.track.mode =
          isSelected && !hiddenByVisitor ? "showing" : "disabled";
      }
    });
  });
};

// The page ships in Portuguese, so its own markup is the pt-BR catalogue.
const portugueseMessages = {
  title: document.title,
  description: description?.getAttribute("content"),
};
i18nElements.forEach((element) => {
  portugueseMessages[element.dataset.i18n] = element.textContent;
});
i18nAriaLabelElements.forEach((element) => {
  portugueseMessages[element.dataset.i18nAriaLabel] =
    element.getAttribute("aria-label");
});
i18nAltElements.forEach((element) => {
  portugueseMessages[element.dataset.i18nAlt] = element.getAttribute("alt");
});

const translations = {
  "pt-BR": portugueseMessages,
  "en-US": englishMessages,
};

const setLanguage = (language) => {
  const messages = translations[language];
  if (!messages) {
    return;
  }

  document.documentElement.lang = language;
  document.title = messages.title;
  description?.setAttribute("content", messages.description);

  i18nElements.forEach((element) => {
    const key = element.dataset.i18n;
    if (key && messages[key]) {
      element.textContent = messages[key];
    }
  });

  i18nAriaLabelElements.forEach((element) => {
    const key = element.dataset.i18nAriaLabel;
    if (key && messages[key]) {
      element.setAttribute("aria-label", messages[key]);
    }
  });

  i18nAltElements.forEach((element) => {
    const key = element.dataset.i18nAlt;
    if (key && messages[key]) {
      element.setAttribute("alt", messages[key]);
    }
  });

  languageButtons.forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.language === language),
    );
  });

  syncCaptionTracks(language);
};

languageButtons.forEach((button) => {
  button.addEventListener("click", () => {
    setLanguage(button.dataset.language);
  });
});
