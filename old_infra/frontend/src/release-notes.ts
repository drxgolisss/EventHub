import type { Language } from "./i18n";

export interface ReleaseNote {
  id: string;
  date: string;
  title: Record<Language, string>;
  description: Record<Language, string>;
}

// Add newly shipped changes at the top. The first id controls the unread dot.
export const releaseNotes: ReleaseNote[] = [
  {
    id: "2026-09-14-fullscreen-bracket-head-to-head",
    date: "2026-09-14",
    title: { en: "Full-screen bracket and matchup stats", uk: "Повноекранна сітка та статистика пари" },
    description: {
      en: "Open the bracket full screen from its top-left corner. Tap a match with two players to see their win percentages, game-type record, and recent meetings.",
      uk: "Відкривайте сітку на весь екран кнопкою у верхньому лівому куті. Натисніть на матч із двома гравцями, щоб переглянути відсоток перемог, статистику за типами гри та останні зустрічі.",
    },
  },
  {
    id: "2026-09-14-clearer-bracket-routing",
    date: "2026-09-14",
    title: { en: "Clearer bracket routing", uk: "Зрозуміліші переходи в сітці" },
    description: {
      en: "Match numbers and the winner/loser destination labels are now larger, bolder, and easier to follow on phones.",
      uk: "Номери матчів і позначки переходів для переможця та переможеного тепер більші, жирніші й помітніші на телефонах.",
    },
  },
  {
    id: "2026-09-14-saved-language-clean-bracket",
    date: "2026-09-14",
    title: { en: "Saved language and cleaner brackets", uk: "Збережена мова та чистіша сітка" },
    description: {
      en: "Bespin now remembers your selected language after the app closes. Tournament brackets use a clean background without the grid, their guidance follows the selected language, and Telegram-sharing text is clearer in light mode.",
      uk: "Bespin тепер пам’ятає вибрану мову після закриття програми. Турнірна сітка має чистий фон без клітинок, підказки біля неї відображаються вибраною мовою, а текст про поширення Telegram став чіткішим у світлій темі.",
    },
  },
  {
    id: "2026-09-14-mobile-type",
    date: "2026-09-14",
    title: { en: "Larger, clearer text on phones", uk: "Більший і чіткіший текст на телефонах" },
    description: {
      en: "Titles, player names, match details, forms, and frequently used buttons are now larger across the player and Admin workflows. Tournament brackets also open at a more readable zoom level.",
      uk: "Заголовки, імена гравців, деталі матчів, форми та часто використовувані кнопки тепер більші в режимах гравця й адміна. Турнірна сітка також відкривається у зручнішому масштабі.",
    },
  },
  {
    id: "2026-09-14-light-theme",
    date: "2026-09-14",
    title: { en: "Bespin in light mode", uk: "Світла тема Bespin" },
    description: {
      en: "Use the new sun and moon switch beside the language and updates controls. The complete player and Admin interface, including tournament brackets, now supports a warm light theme with Bespin orange accents.",
      uk: "Перемикайте тему новою кнопкою із сонцем або місяцем біля вибору мови та оновлень. Увесь інтерфейс гравця й адміна, включно з турнірною сіткою, тепер має теплу світлу тему з помаранчевими акцентами Bespin.",
    },
  },
  {
    id: "2026-09-14-admin-dashboard",
    date: "2026-09-14",
    title: { en: "A cleaner Admin workspace", uk: "Оновлений простір адміна" },
    description: {
      en: "Admin tools are now organized into Challenges, Tournaments, and Player management. Finished challenges are hidden until requested, and admins can add registered Bespin players directly to a tournament before generating its bracket.",
      uk: "Інструменти адміна тепер поділено на виклики, турніри та керування гравцями. Завершені виклики приховані до запиту, а адміни можуть додавати зареєстрованих у Bespin гравців до турніру перед створенням сітки.",
    },
  },
  {
    id: "2026-09-10-my-games-and-tournament-elo",
    date: "2026-09-10",
    title: { en: "Games, Elo, and season ranking", uk: "Ігри, Elo та сезонний рейтинг" },
    description: {
      en: "My games combines personal and tournament matches. New tournament results update Elo and the separate season-points ranking, while the main admin can remove any tournament.",
      uk: "Розділ «Мої ігри» об’єднує особисті й турнірні матчі. Нові результати турнірів змінюють Elo та окремий сезонний рейтинг за очками, а головний адмін може видалити будь-який турнір.",
    },
  },
  {
    id: "2026-09-10-direct-challenges",
    date: "2026-09-10",
    title: { en: "Private player challenges", uk: "Приватні виклики гравцям" },
    description: {
      en: "You can now search for a specific 1v1 opponent. The invitation is visible only to that player, and the bot sends them the match details with a button to open Bespin.",
      uk: "Тепер можна знайти конкретного суперника для гри 1на1. Запрошення бачить лише цей гравець, а бот надсилає йому деталі матчу та кнопку для відкриття Bespin.",
    },
  },
  {
    id: "2026-09-09-profile-match-history",
    date: "2026-09-09",
    title: { en: "Recent matches in Profile", uk: "Останні матчі у профілі" },
    description: {
      en: "Profile now shows your latest challenge and tournament matches, five at a time, with scores, results, and Elo changes.",
      uk: "У профілі тепер показано ваші останні матчі викликів і турнірів — по п’ять, із рахунком, результатом і зміною Elo.",
    },
  },
  {
    id: "2026-09-09-challenge-elo",
    date: "2026-09-09",
    title: { en: "Elo-rated challenge matches", uk: "Elo-рейтинг у матчах викликів" },
    description: {
      en: "Every recorded 1v1 challenge match now updates both players’ Elo. Expected wins move fewer points, upsets move more, and admin corrections safely recalculate later results.",
      uk: "Кожен записаний матч виклику 1на1 тепер оновлює Elo обох гравців. Очікувані перемоги дають менше очок, сенсаційні — більше, а виправлення адміна безпечно перераховують наступні результати.",
    },
  },
  {
    id: "2026-09-09-miienko-player-merge",
    date: "2026-09-09",
    title: { en: "Player histories cleaned up", uk: "Історії гравців упорядковано" },
    description: {
      en: "Duplicate and transliterated names are now merged under their standard English names, and trial bot accounts are excluded from Head2Head.",
      uk: "Дублікати й транслітеровані імена тепер об’єднано під стандартними англійськими іменами, а тестових ботів виключено з особистих зустрічей.",
    },
  },
  {
    id: "2026-09-09-head-to-head",
    date: "2026-09-09",
    title: { en: "Head2Head statistics", uk: "Статистика особистих зустрічей" },
    description: {
      en: "Ratings now lets you compare two players across every recorded match, including win totals, percentages, disciplines, and match history.",
      uk: "У рейтингу тепер можна порівняти двох гравців за всіма записаними матчами: перемоги, відсотки, дисципліни та історія зустрічей.",
    },
  },
  {
    id: "2026-09-09-registration-deadline",
    date: "2026-09-09",
    title: { en: "Flexible registration deadline", uk: "Гнучкий час завершення реєстрації" },
    description: {
      en: "Admins can now change when registration closes until the tournament bracket is generated.",
      uk: "Адміни тепер можуть змінювати час завершення реєстрації, доки турнірну сітку не створено.",
    },
  },
  {
    id: "2026-09-09-score-groups",
    date: "2026-09-09",
    title: { en: "Organized match controls", uk: "Упорядковане керування матчами" },
    description: {
      en: "Admin Scores are now separated into Ongoing, Upcoming, and Finished sections, in that order.",
      uk: "Результати для адміна тепер поділено на розділи: матчі, що тривають, майбутні та завершені — саме в такому порядку.",
    },
  },
  {
    id: "2026-09-09-home-tournament-priority",
    date: "2026-09-09",
    title: { en: "The next tournament on Home", uk: "Наступний турнір на головній" },
    description: {
      en: "Home now shows the closest upcoming tournament, falling back to the latest completed event only when no future tournament is available.",
      uk: "Головна сторінка тепер показує найближчий майбутній турнір, а останній завершений — лише коли майбутніх подій немає.",
    },
  },
  {
    id: "2026-09-09-keyboard-navigation-fix",
    date: "2026-09-09",
    title: { en: "More room above the keyboard", uk: "Більше місця над клавіатурою" },
    description: {
      en: "The bottom navigation now moves out of the way while editing a field on mobile and returns when the keyboard closes.",
      uk: "Нижня навігація тепер ховається під час редагування поля на мобільному пристрої та повертається після закриття клавіатури.",
    },
  },
  {
    id: "2026-09-09-mobile-input-focus",
    date: "2026-09-09",
    title: { en: "Stable mobile form focus", uk: "Стабільний фокус полів на мобільних" },
    description: {
      en: "Form fields no longer trigger disruptive automatic page zoom when focused on iPhone and Telegram mobile WebViews.",
      uk: "Поля форм більше не спричиняють незручне автоматичне масштабування сторінки на iPhone і в мобільному Telegram.",
    },
  },
  {
    id: "2026-09-09-continuation-score-inputs",
    date: "2026-09-09",
    title: { en: "Direct score entry", uk: "Пряме введення рахунку" },
    description: {
      en: "Free pyramid with continuation now uses numeric score fields, making results such as 40:35 fast to enter.",
      uk: "Для вільної піраміди з продовженням тепер доступні числові поля, щоб швидко вводити результати на кшталт 40:35.",
    },
  },
  {
    id: "2026-09-08-organizer-selector-visibility",
    date: "2026-09-08",
    title: { en: "Clearer tournament selection", uk: "Помітніший вибір турніру" },
    description: {
      en: "The Tournament to manage selector is now larger and easier to see in Admin mode.",
      uk: "Поле вибору турніру для керування тепер більше й помітніше в режимі адміна.",
    },
  },
  {
    id: "2026-09-08-inline-match-control",
    date: "2026-09-08",
    title: { en: "Faster admin scoring", uk: "Швидше внесення результатів адміном" },
    description: {
      en: "A selected match now opens its score controls directly beneath the match row, and saving one result preserves every other live match state.",
      uk: "Елементи керування рахунком тепер відкриваються одразу під вибраним матчем, а збереження одного результату не змінює статус інших активних матчів.",
    },
  },
  {
    id: "2026-09-08-tournament-organizer-tools",
    date: "2026-09-08",
    title: { en: "Tournament teams and score corrections", uk: "Команди турнірів і виправлення результатів" },
    description: {
      en: "Admins can correct completed match scores, add tournament-specific admins by Telegram username, and switch between Player and Admin modes.",
      uk: "Адміни можуть виправляти результати завершених матчів, додавати адмінів окремого турніру за ім’ям у Telegram і перемикатися між режимами гравця та адміна.",
    },
  },
  {
    id: "2026-09-08-live-next-match",
    date: "2026-09-08",
    title: { en: "Your next match on Home", uk: "Ваш наступний матч на головній" },
    description: {
      en: "Home now follows your active bracket node and shows the opponent, match number, and assigned table when available.",
      uk: "Головна сторінка тепер показує ваш активний вузол сітки: суперника, номер матчу та призначений стіл, коли вони відомі.",
    },
  },
  {
    id: "2026-09-08-telegram-swipe-fix",
    date: "2026-09-08",
    title: { en: "Bracket swipe fix", uk: "Виправлено жести на сітці" },
    description: {
      en: "Dragging the bracket from the top of the page no longer triggers Telegram’s minimize gesture.",
      uk: "Перетягування сітки на початку сторінки більше не запускає жест згортання Telegram.",
    },
  },
  {
    id: "2026-09-08-player-flow-polish",
    date: "2026-09-08",
    title: { en: "Clearer tournament actions", uk: "Зрозуміліші дії в турнірі" },
    description: {
      en: "Registered players now see View on the home card, and Telegram match calls include the assigned table number.",
      uk: "Після реєстрації на головній картці відображається кнопка перегляду, а виклик на матч у Telegram містить призначений номер столу.",
    },
  },
  {
    id: "2026-09-08-live-match-status",
    date: "2026-09-08",
    title: { en: "Live match status on the bracket", uk: "Статус матчу на турнірній сітці" },
    description: {
      en: "Ready matches are green, live matches are red, and admins assign a table when starting directly from the bracket.",
      uk: "Готові матчі позначено зеленим, активні — червоним, а адмін призначає стіл під час запуску матчу безпосередньо із сітки.",
    },
  },
  {
    id: "2026-09-08-telegram-match-calls",
    date: "2026-09-08",
    title: { en: "Telegram match calls", uk: "Виклики на матч у Telegram" },
    description: {
      en: "The admin can now call a match and both players receive a Telegram message naming their opponent.",
      uk: "Тепер адмін може викликати гравців на матч, і обидва отримають у Telegram повідомлення з ім’ям суперника.",
    },
  },
  {
    id: "2026-09-08-update-journal",
    date: "2026-09-08",
    title: { en: "What’s new in Bespin", uk: "Що нового в Bespin" },
    description: {
      en: "The notification bell now opens this update journal, where new features and important fixes will be announced.",
      uk: "Тепер кнопка сповіщень відкриває журнал оновлень із новими функціями та важливими виправленнями.",
    },
  },
  {
    id: "2026-09-08-rating-awards",
    date: "2026-09-08",
    title: { en: "Tournament rating points", uk: "Рейтингові очки за турніри" },
    description: {
      en: "Finishing a tournament now calculates every player’s place and points, then updates the overall and discipline ratings.",
      uk: "Після завершення турніру система визначає місце й очки кожного гравця та оновлює загальний рейтинг і рейтинг за дисципліною.",
    },
  },
  {
    id: "2026-09-08-bracket-gestures",
    date: "2026-09-08",
    title: { en: "Smoother bracket navigation", uk: "Зручніша навігація сіткою" },
    description: {
      en: "The bracket can now be moved with one finger and zoomed with a pinch gesture on phones and trackpads.",
      uk: "Тепер сітку можна пересувати одним пальцем і масштабувати жестом щипка на телефоні або трекпаді.",
    },
  },
];

export const latestReleaseNoteId = releaseNotes[0].id;
