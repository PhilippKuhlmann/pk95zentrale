// PK95 Monitoring Zentrale web UI: single page app (vanilla JS), design of PK95 Core.
// Icons, helpers, API, toasts, dialogs and forms are copied from PK95 Monitoring (web/app.js) – keep them in sync.
"use strict";

const ICONS = {
"chevron-left": "M15.75 19.5L8.25 12l7.5-7.5",
"chevron-right": "M8.25 4.5l7.5 7.5-7.5 7.5",
"zoom-out": "M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607zM13.5 10.5h-6",
"move": "M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5",
"reduce": "M9 9V4.5M9 9H4.5M9 9L3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5l5.25 5.25",
"enlarge": "M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15",
"home": "M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.250c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25",
"apps": "M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z",
"server": "M21.75 17.25v-.228a4.5 4.5 0 00-.12-1.03l-2.268-9.64a3.375 3.375 0 00-3.285-2.602H7.923a3.375 3.375 0 00-3.285 2.602l-2.268 9.64a4.5 4.5 0 00-.12 1.03v.228m19.5 0a3 3 0 01-3 3H5.25a3 3 0 01-3-3m19.5 0a3 3 0 00-3-3H5.25a3 3 0 00-3 3m16.5 0h.008v.008h-.008v-.008zm-3 0h.008v.008h-.008v-.008z",
"rocket": "M15.59 14.37a6 6 0 01-5.84 7.38v-4.8m5.84-2.58a14.98 14.98 0 006.16-12.12A14.98 14.98 0 009.631 8.41m5.96 5.96a14.926 14.926 0 01-5.841 2.58m-.119-8.54a6 6 0 00-7.381 5.84h4.8m2.581-5.84a14.927 14.927 0 00-2.58 5.84m2.699 2.7c-.103.021-.207.041-.311.06a15.09 15.09 0 01-2.448-2.448 14.9 14.9 0 01.06-.312m-2.24 2.39a4.493 4.493 0 00-1.757 4.306 4.493 4.493 0 004.306-1.758M16.5 9a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z",
"cog": "M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z M15 12a3 3 0 11-6 0 3 3 0 016 0z",
"plus": "M12 4.5v15m7.5-7.5h-15",
"pencil": "M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10",
"trash": "M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0",
"play": "M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z",
"stop": "M5.25 7.5A2.25 2.25 0 017.5 5.25h9a2.25 2.25 0 012.25 2.25v9a2.25 2.25 0 01-2.25 2.25h-9a2.25 2.25 0 01-2.25-2.25v-9z",
"power": "M5.636 5.636a9 9 0 1012.728 0M12 3v9",
"refresh": "M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99",
"external": "M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25",
"check": "M4.5 12.75l6 6 9-13.5",
"x": "M6 18L18 6M6 6l12 12",
"clock": "M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z",
"warn": "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z",
"key": "M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z",
"globe": "M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418",
"copy": "M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75",
"eye": "M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z M15 12a3 3 0 11-6 0 3 3 0 016 0z",
"eye-off": "M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88",
"cpu": "M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 002.25-2.25V6.75a2.25 2.25 0 00-2.25-2.25H6.75A2.25 2.25 0 004.5 6.75v10.5a2.25 2.25 0 002.25 2.25zm.75-12h9v9h-9v-9z",
"box": "M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9",
"back": "M15 19l-7-7 7-7",
"lock": "M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z",
"logout": "M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75",
"users": "M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z",
  "user": "M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.5 20.25a7.5 7.5 0 0115 0",
"sparkles": "M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z",
"list": "M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zM3.75 12h.007v.008H3.75V12zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm-.375 5.25h.007v.008H3.75v-.008zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z",
"link": "M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244",
"signal": "M9.348 14.651a3.75 3.75 0 010-5.303m5.304 0a3.75 3.75 0 010 5.303m-7.425 2.122a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546M5.106 18.894c-3.808-3.808-3.808-9.98 0-13.789m13.788 0c3.808 3.808 3.808 9.981 0 13.79M12 12h.008v.007H12V12zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z",
"info": "M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z",
"shield": "M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z",
"chevron-down": "M19.5 8.25l-7.5 7.5-7.5-7.5",
"arrow-right": "M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3",
"terminal": "M6.75 7.5l3 2.25-3 2.25m4.5 0h3m-9 8.25h13.5A2.25 2.25 0 0021 18V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v12a2.25 2.25 0 002.25 2.25z",
"database": "M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125",
"archive": "M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z",
"calendar": "M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5",
"folder": "M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z",
"sync": "M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5",
"bell": "M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0",
"download": "M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3",
"eject": "M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5",
"restore": "M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3",
"menu": "M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5",
"search": "M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z",
"moon": "M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z",
"sun": "M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z",
"usb": "M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 002.25-2.25V6.75a2.25 2.25 0 00-2.25-2.25H6.75A2.25 2.25 0 004.5 6.75v10.5a2.25 2.25 0 002.25 2.25zm.75-12h9v9h-9v-9z",
"disk": "M5.25 14.25h13.5m-13.5 0a3 3 0 01-3-3m3 3a3 3 0 100 6h13.5a3 3 0 100-6m-16.5-3a3 3 0 013-3h13.5a3 3 0 013 3m-19.5 0a4.5 4.5 0 01.9-2.7L5.737 5.1a3.375 3.375 0 012.7-1.35h7.126c1.062 0 2.062.5 2.7 1.35l2.587 3.45a4.5 4.5 0 01.9 2.7m0 0a3 3 0 01-3 3m0 3h.008v.008h-.008v-.008zm0-6h.008v.008h-.008v-.008zm-3 6h.008v.008h-.008v-.008zm0-6h.008v.008h-.008v-.008z",
"desktop": "M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25",
"chart": "M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z",
"wrench": "M21.75 6.75a4.5 4.5 0 01-4.884 4.484c-1.076-.091-2.264.071-2.95.904l-7.152 8.684a2.548 2.548 0 11-3.586-3.586l8.684-7.152c.833-.686.995-1.874.904-2.95a4.5 4.5 0 016.336-4.486l-3.276 3.276a3.004 3.004 0 002.25 2.25l3.276-3.276c.256.565.398 1.192.398 1.852z",
"bolt": "M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z",
"printer": "M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0110.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0l.229 2.523a1.125 1.125 0 01-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0021 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 00-1.913-.247M6.34 18H5.25A2.25 2.25 0 013 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 011.913-.247m10.5 0a48.536 48.536 0 00-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5zm-3 0h.008v.008H15V10.5z",
"pulse": "M3 12h4l3-8 4 16 3-8h4",
};

// ---------- helpers ----------
const app = document.getElementById("app");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const icon = (name, cls = "") => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || ICONS.box}"/></svg>`;
const qs = (sel, root = document) => root.querySelector(sel);
const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
const enc = encodeURIComponent;
const NNBSP = " "; // narrow no-break space between a number and its unit
const nowSec = () => Math.floor(Date.now() / 1000);
const isNum = (v) => v !== null && v !== undefined && v !== "" && isFinite(v);
const int = (v) => (isFinite(v) ? Math.round(Number(v)) : 0); // API counts, safe to interpolate

function fmtBytes(n) {
  if (!n || !isFinite(n)) return "0 B";
  const u = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (n >= 100 || i === 0 ? n.toFixed(0) : n.toFixed(1)).replace(".", ",") + " " + u[i];
}
function fmtTime(ts, withYear) {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  const p = (x) => String(x).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${withYear ? d.getFullYear() : ""} ${p(d.getHours())}:${p(d.getMinutes())}`; // "11.11. 21:09", not "11.11.21:09"
}
function fmtAgo(ts) {
  if (!ts) return "nie";
  const s = Math.round(Date.now() / 1000 - ts);
  if (s < 60) return "gerade eben";
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
  const d = Math.round(s / 86400);
  return d === 1 ? "gestern" : `vor ${d} Tagen`;
}
// fmtSince: "seit 5 Min." for state changes and open alerts.
function fmtSince(ts) {
  if (!ts) return "";
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 60) return "seit weniger als 1 Min.";
  if (s < 3600) return `seit ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `seit ${Math.floor(s / 3600)} Std.`;
  const d = Math.floor(s / 86400);
  return `seit ${d} ${d === 1 ? "Tag" : "Tagen"}`;
}
function fmtDur(a, b) {
  if (!a || !b) return "";
  const s = b - a;
  if (s < 60) return s + " s";
  if (s < 3600) return Math.round(s / 60) + " Min.";
  return (s / 3600).toFixed(1).replace(".", ",") + " Std.";
}
// fmtUptime: seconds as "3 Tage 4 Std." / "5 Std. 12 Min." / "7 Min.".
function fmtUptime(s) {
  s = Math.max(0, Math.round(s || 0));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d.toLocaleString("de-DE")} ${d === 1 ? "Tag" : "Tage"}${h ? ` ${h} Std.` : ""}`;
  if (h) return `${h} Std.${m ? ` ${m} Min.` : ""}`;
  if (m) return `${m} Min.`;
  return `${s} s`;
}
function fmtNum(v, max = 1) {
  if (!isNum(v)) return "—";
  return Number(v).toLocaleString("de-DE", { maximumFractionDigits: max });
}
const fmtPct = (v) => (isNum(v) ? fmtNum(v, Math.abs(v) < 10 ? 1 : 0) + NNBSP + "%" : "—");
// fmtVal formats a metric value by its unit (see DESIGN.md "Metrics").
function fmtVal(v, unit) {
  if (!isNum(v)) return "—";
  v = Number(v);
  switch (unit) {
    case "%": return fmtPct(v);
    case "B": return fmtBytes(v);
    case "B/s": return fmtBytes(v) + "/s";
    case "ms": return fmtNum(v, v < 10 ? 1 : 0) + NNBSP + "ms";
    case "s": return fmtUptime(v);
    case "d": { const n = Math.floor(v); return `${n.toLocaleString("de-DE")} ${n === 1 ? "Tag" : "Tage"}`; }
    case "min": return fmtNum(v, 0) + NNBSP + "Min.";
    case "1/s": return fmtNum(v, 2) + "/s";
    case "rpm": return fmtNum(v, 0) + NNBSP + "U/min";
    case "":
    case undefined:
    case null: return fmtNum(v, 2);
    default: return fmtNum(v, 1) + NNBSP + unit;
  }
}
function fmtSpeed(bps) {
  if (!bps) return "";
  if (bps >= 1e9) return fmtNum(bps / 1e9, 1) + " Gbit/s";
  if (bps >= 1e6) return fmtNum(bps / 1e6, 0) + " Mbit/s";
  return fmtNum(bps / 1e3, 0) + " kbit/s";
}
function pct(used, total) { return total ? Math.round((used * 100) / total) : 0; }
function usageBar(used, total) {
  if (!total) return `<div class="usage"><span class="track"></span><span class="pct">—</span></div>`;
  const p = pct(used, total);
  const cls = p >= 90 ? "bad" : p >= 75 ? "warn" : "";
  return `<div class="usage" title="${fmtBytes(used)} von ${fmtBytes(total)}"><span class="track"><span class="fill ${cls}" style="width:${p}%"></span></span><span class="pct">${p} %</span></div>`;
}
// pctBar draws a usage bar from a percentage (high = bad); levelBar the other way round (battery, toner).
// With a check state the colour follows that state (the configured thresholds) instead of the fixed limits.
function pctBar(p, title = "", low = false, st = "") {
  if (!isNum(p)) return `<div class="usage"><span class="track"></span><span class="pct">—</span></div>`;
  const w = Math.max(0, Math.min(100, p));
  const cls = st ? ({ crit: "bad", warn: "warn" }[st] || "") : low ? (p <= 10 ? "bad" : p <= 25 ? "warn" : "") : (p >= 90 ? "bad" : p >= 75 ? "warn" : "");
  return `<div class="usage"${title ? ` title="${esc(title)}"` : ""}><span class="track"><span class="fill ${cls}" style="width:${w.toFixed(1)}%"></span></span><span class="pct">${Math.round(p)}${NNBSP}%</span></div>`;
}
const levelBar = (p, title, st) => pctBar(p, title, true, st);
const pill = (text, tone = "", dot = false, pulse = false) => `<span class="pill ${tone} ${pulse ? "pulse" : ""}">${dot ? '<span class="d"></span>' : ""}${esc(text)}</span>`;
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
// rid returns a random 6-character id for new network checks.
function rid() {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789", b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return [...b].map((x) => a[x % a.length]).join("");
}
function groupBy(list, keyFn) {
  const m = new Map();
  for (const x of list) { const k = keyFn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return [...m.entries()];
}
const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "de", { numeric: true });

// ---------- API ----------
async function api(method, path, body) {
  const opt = { method, headers: { "X-PK95": "1", ...(personActive() ? { "X-PK95-Active": "1" } : {}) }, credentials: "same-origin" };
  if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(path, opt); } catch (e) { throw Object.assign(new Error("Server nicht erreichbar."), { network: true }); }
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty */ }
  if (res.status === 401 && !path.startsWith("/api/login") && !path.startsWith("/api/setup") && !path.startsWith("/api/account")) {
    if (state.user) sessionEnded();
    throw new Error(data.error || "Bitte anmelden.");
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { fields: data.fields || null, status: res.status });
  return data;
}
const GET = (p) => api("GET", p);
const POST = (p, b) => api("POST", p, b ?? {});
const PUT = (p, b) => api("PUT", p, b ?? {});
const DEL = (p) => api("DELETE", p);

// ---------- end of a sign-in (as in PK95 ProxBackup) ----------
// A sign-in ends after a time without use and at the latest after a maximum duration (settings,
// "Abmeldung"). The pages refresh themselves; only requests shortly after a click, key or scroll
// of the person carry X-PK95-Active and count as use.
let lastInput = Date.now();
for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true });
function personActive() { return Date.now() - lastInput < 60000; }
const SESSION_WARN = 120; // s before the end
let sessionDlg = null, maxWarned = false;
function sessionEnded() {
  state.user = null; state.expired = true;
  qsa("dialog[open]").forEach((d) => d.close());
  render();
}
function signedIn(r, name) {
  state.user = r.user || name; state.role = r.role; state.expired = maxWarned = false;
  app.innerHTML = "";
  render();
}
async function signOut() {
  state.user = null; state.ov = null; // first: a check running meanwhile must not call it expired
  await POST("/api/logout").catch(() => {});
  render();
}
async function checkSession() {
  if (!state.user) return;
  let s;
  try { s = await GET("/api/session"); } catch (e) { return; } // server away: the next round asks again
  if (!state.user) return;
  if (!s.user) return sessionEnded();
  const ss = s.session;
  if (ss.left > SESSION_WARN) { if (sessionDlg) sessionDlg.close(); }
  else if (!ss.max || !maxWarned) sessionWarning(ss);
}
setInterval(checkSession, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkSession(); }); // e.g. the computer wakes up
function sessionWarning(ss) {
  const end = Date.now() + ss.left * 1000;
  if (sessionDlg) { sessionDlg.dataset.end = end; return; }
  if (ss.max) maxWarned = true;
  const idle = ss.idle_minutes;
  const why = ss.max ? "Eine Anmeldung gilt nur begrenzt lange." : `Nach ${sessionTime(idle).replace(/^1 Stunde$/, "einer Stunde")} ohne Benutzung endet die Anmeldung.`;
  const d = sessionDlg = openDialog(`<div class="dlg-head"><span class="dlg-ic">${icon("clock")}</span>
      <div class="grow"><div class="dlg-title">${ss.max ? "Anmeldung endet bald" : "Abmeldung wegen Inaktivität"}</div><p class="dlg-text">${why} Abmeldung in <b class="mono" data-left></b>.</p></div></div>
    <div class="dlg-foot" style="margin-top:20px"><button class="btn gray" type="button" data-out>Jetzt abmelden</button><button class="btn" type="button" data-stay autofocus>${ss.max ? "Verstanden" : "Angemeldet bleiben"}</button></div>`);
  d.dataset.end = end;
  const out = qs("[data-left]", d);
  const tick = () => {
    const left = Math.max(0, Math.ceil((Number(d.dataset.end) - Date.now()) / 1000));
    out.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    if (left === 0) { clearInterval(timer); setTimeout(checkSession, 1000); }
  };
  const timer = setInterval(tick, 1000);
  tick();
  // closing it in any way is a click or key of the person: the check renews the sign-in
  d.addEventListener("close", () => { clearInterval(timer); sessionDlg = null; checkSession(); });
  qs("[data-stay]", d).onclick = () => d.close();
  qs("[data-out]", d).onclick = () => { signOut(); d.close(); };
}
const sessionTime = (min) => min < 60 ? `${min} Minuten` : min === 60 ? "1 Stunde" : min < 1440 || min % 1440 ? `${fmtNum(min / 60, 1)} Stunden` : min === 1440 ? "1 Tag" : `${min / 1440} Tage`;

// ---------- toasts ----------
function toast(text, kind = "ok") {
  const box = document.getElementById("toasts");
  // a modal dialog covers everything outside it: show the toast inside (openDialog moves it back)
  (qsa("dialog[open]").pop() || document.body).appendChild(box);
  const el = document.createElement("div");
  el.className = "toast " + (kind === "error" ? "error" : "");
  el.setAttribute("role", kind === "error" ? "alert" : "status");
  el.innerHTML = `<span class="tic">${icon(kind === "error" ? "warn" : "check")}</span><span class="tt">${esc(text)}</span><button type="button" aria-label="Schließen">${icon("x")}</button>`;
  el.querySelector("button").onclick = () => el.remove();
  box.appendChild(el);
  if (kind !== "error") setTimeout(() => el.remove(), 4000);
}
const toastErr = (e) => toast(e.message || String(e), "error");

// ---------- dialogs ----------
function openDialog(html, cls = "") {
  const d = document.createElement("dialog");
  d.className = cls;
  d.innerHTML = html;
  document.body.appendChild(d);
  d.addEventListener("close", () => {
    const t = qs("#toasts", d);
    if (t) document.body.appendChild(t);
    setTimeout(() => d.remove(), 0);
  });
  d.addEventListener("click", (e) => { if (e.target === d && !d.dataset.busy) d.close(); });
  d.showModal();
  return d;
}

function confirmDialog({ title, text = "", button = "Löschen", tone = "red", ic }) {
  return new Promise((resolve) => {
    const d = openDialog(`
      <div class="dlg-head"><span class="dlg-ic ${tone === "red" ? "red" : ""}">${icon(ic || (tone === "red" ? "trash" : "refresh"))}</span>
        <div class="grow"><div class="dlg-title">${esc(title)}</div>${text ? `<p class="dlg-text">${text}</p>` : ""}</div></div>
      <div class="dlg-foot" style="margin-top:20px"><button class="btn gray" data-r="0" type="button" autofocus>Abbrechen</button><button class="btn ${tone === "red" ? "red" : ""}" data-r="1" type="button">${esc(button)}</button></div>`);
    let result = false;
    qsa("[data-r]", d).forEach((b) => b.onclick = () => { result = b.dataset.r === "1"; d.close(); });
    d.addEventListener("close", () => resolve(result));
    qs('[data-r="0"]', d).focus();
  });
}

// field(spec) renders one form field. spec: {name, label, type, value, hint, options, required, placeholder, wide, mono, list, step, min, max}
function field(f) {
  const id = "f-" + f.name;
  const req = f.required ? '<span class="req" aria-hidden="true">*</span>' : "";
  const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : "";
  const cls = f.mono ? ' class="mono"' : "";
  let input = "";
  switch (f.type) {
    case "select":
      input = `<select id="${id}" name="${f.name}">${(f.options || []).map((o) => {
        const [v, l, dis] = Array.isArray(o) ? o : [o, o];
        return `<option value="${esc(v)}" ${String(v) === String(f.value ?? "") ? "selected" : ""} ${dis ? "disabled" : ""}>${esc(l)}</option>`;
      }).join("")}</select>`;
      break;
    case "checkbox":
      return `<div class="field ${f.wide ? "wide" : ""}" data-field="${f.name}"><label class="check"><input type="checkbox" id="${id}" name="${f.name}" ${f.value ? "checked" : ""}><span class="ct"><span>${esc(f.label)}</span>${f.hint ? `<small>${esc(f.hint)}</small>` : ""}</span></label><span class="err" hidden></span></div>`;
    case "radio":
      return `<div class="field wide" data-field="${f.name}">${f.label ? `<span class="fl">${esc(f.label)}${req}</span>` : ""}<div class="radio-cards">${(f.options || []).map(([v, l, h]) =>
        `<label class="radio-card"><input type="radio" name="${f.name}" value="${esc(v)}" ${String(v) === String(f.value) ? "checked" : ""}><span><b>${esc(l)}</b>${h ? `<small>${esc(h)}</small>` : ""}</span></label>`).join("")}</div><span class="err" hidden></span>${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ""}</div>`;
    case "textarea":
      input = `<textarea id="${id}" name="${f.name}"${ph}${cls} rows="${f.rows || 3}">${esc(f.value)}</textarea>`;
      break;
    case "html":
      return `<div class="field ${f.wide ? "wide" : ""}" data-field="${f.name || ""}">${f.html}</div>`;
    default:
      input = `<input type="${f.type || "text"}" id="${id}" name="${f.name}" value="${esc(f.value)}"${ph}${cls} ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : 'autocomplete="off"'} ${f.min !== undefined ? `min="${f.min}"` : ""} ${f.max !== undefined ? `max="${f.max}"` : ""} ${f.step !== undefined ? `step="${f.step}"` : ""} ${f.list ? `list="${f.list}"` : ""} spellcheck="false">`;
  }
  if (f.button) input = `<div class="inline">${input}<button type="button" class="btn gray" data-fbtn="${f.name}">${esc(f.button)}</button></div>`;
  return `<div class="field ${f.wide ? "wide" : ""}" data-field="${f.name}"><label class="fl" for="${id}">${esc(f.label)}${req}</label>${input}${f.hint ? `<span class="hint">${f.hintHTML ? f.hint : esc(f.hint)}</span>` : ""}<span class="err" hidden></span></div>`;
}

function formValues(root) {
  const v = {};
  qsa("input, select, textarea", root).forEach((el) => {
    if (!el.name) return;
    if (el.type === "checkbox") v[el.name] = el.checked;
    else if (el.type === "radio") { if (el.checked) v[el.name] = el.value; }
    else if (el.type === "number") v[el.name] = el.value === "" ? 0 : Number(el.value);
    else v[el.name] = el.value;
  });
  return v;
}

function showErrors(root, err) {
  qsa(".err", root).forEach((e) => { e.hidden = true; e.textContent = ""; });
  qsa("[aria-invalid]", root).forEach((e) => e.removeAttribute("aria-invalid"));
  const box = qs(".form-error", root);
  if (box) { box.hidden = true; box.textContent = ""; }
  if (!err) return;
  if (err.status === 403) { toastErr(err); return; } // refused as a whole, nothing to correct in the form
  let shown = false;
  if (err.fields) {
    for (const [k, msg] of Object.entries(err.fields)) {
      const f = qs(`[data-field="${CSS.escape(k)}"]`, root);
      if (!f) continue;
      const e = qs(".err", f);
      if (!e) continue;
      e.textContent = msg; e.hidden = false; shown = true;
      const inp = qs("input, select, textarea", f);
      if (inp) inp.setAttribute("aria-invalid", "true");
    }
  }
  if (!shown || !err.fields) { if (box) { box.textContent = err.message; box.hidden = false; } else toastErr(err); }
  else if (box && Object.keys(err.fields).some((k) => !qs(`[data-field="${CSS.escape(k)}"]`, root))) { box.textContent = Object.values(err.fields).join(" "); box.hidden = false; }
  const first = qs('[aria-invalid="true"]', root);
  if (first) { const sec = first.closest("details"); if (sec) sec.open = true; }
}
// stripErr removes the section prefix ("notify.", "general." …) so errors of PUT /api/settings
// land at the plain field names of the section forms.
function stripErr(err, prefix) {
  if (!err || !err.fields) return err;
  const f = {};
  for (const [k, v] of Object.entries(err.fields)) f[k.startsWith(prefix + ".") ? k.slice(prefix.length + 1) : k] = v;
  return Object.assign(new Error(err.message), { fields: f, status: err.status });
}

// formDialog opens a dialog with fields; submit(values, dialog) may throw (field errors are shown).
function formDialog({ title, text, ic = "pencil", tone = "", fields, submit, button = "Speichern", cls = "wide", extra = "", onMount, extraButtons = "" }) {
  const d = openDialog(`
    <form method="dialog" novalidate>
      <div class="dlg-head"><span class="dlg-ic ${tone}">${icon(ic)}</span><div class="grow"><div class="dlg-title">${esc(title)}</div>${text ? `<p class="dlg-text">${text}</p>` : ""}</div></div>
      <div class="dlg-body"><div class="form-error" hidden></div><div class="form-grid">${fields.map(field).join("")}</div>${extra}</div>
      <div class="dlg-foot">${extraButtons}<span class="spacer"></span><button class="btn gray" type="button" data-cancel>Abbrechen</button><button class="btn ${tone === "red" ? "red" : ""}" type="submit">${esc(button)}</button></div>
    </form>`, cls);
  const form = qs("form", d);
  qs("[data-cancel]", d).onclick = () => d.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = qs('button[type="submit"]', d);
    btn.disabled = true; d.dataset.busy = "1";
    const old = btn.innerHTML;
    btn.innerHTML = `<span class="spinner"></span> ${esc(button)}`;
    try {
      showErrors(d, null);
      const r = await submit(formValues(form), d);
      if (r !== false) d.close();
    } catch (err) { showErrors(d, err); }
    finally { btn.disabled = false; btn.innerHTML = old; delete d.dataset.busy; }
  };
  const first = qs("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea", d);
  if (first) first.focus();
  if (onMount) onMount(d);
  return d;
}

async function run(btn, fn, okText) {
  if (btn) { btn.disabled = true; btn.dataset.html = btn.innerHTML; btn.innerHTML = `<span class="spinner"></span>` + (btn.classList.contains("ib") ? "" : " " + btn.textContent.trim()); }
  try { const r = await fn(); if (okText) toast(okText); return r; }
  catch (e) { toastErr(e); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = btn.dataset.html; } }
}

function codeBlock(text) {
  return `<div class="code"><pre>${esc(text)}</pre><button class="ib" type="button" title="Kopieren" aria-label="Kopieren" data-copy="${esc(text)}">${icon("copy")}</button></div>`;
}
function bindCopy(root) {
  qsa("[data-copy]", root).forEach((b) => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast("Kopiert."); }
    catch (e) { toast("Kopieren nicht möglich – bitte markieren und kopieren.", "error"); }
  });
}
// keepView runs draw, which replaces the content of root, and keeps what the person had there: the
// keyboard focus and the opened <details data-keep>. The focused control is found again by its
// data-fk, else by its link or its data attribute (what it does).
function keepView(root, draw) {
  const open = new Map(qsa("details[data-keep]", root).map((x) => [x.dataset.keep, x.open]));
  const ae = document.activeElement, had = ae && ae !== root && root.contains(ae);
  const at = had && (["data-fk", "href"].find((n) => ae.hasAttribute(n)) || ae.getAttributeNames().find((n) => n.startsWith("data-")));
  const sel = at && `[${at}="${CSS.escape(ae.getAttribute(at))}"]`, nth = at ? qsa(sel, root).indexOf(ae) : 0;
  draw();
  qsa("details[data-keep]", root).forEach((x) => { if (open.has(x.dataset.keep)) x.open = open.get(x.dataset.keep); });
  const n = at && qsa(sel, root)[nth];
  if (n) n.focus({ preventScroll: true });
}
const loadingPanel = () => `<div class="panel flex"><span class="spinner"></span> Lade …</div>`;

// =====================================================================================
// PK95 Monitoring Zentrale – everything below is specific to the Zentrale.
// =====================================================================================

// ---------- labels ----------
const TYPE_LABELS = { __proto__: null, proxmox: "Proxmox VE", agent: "Agent", snmp: "SNMP", nut: "USV (NUT)", net: "Netzwerk", veeam: "Veeam", pbs: "Proxmox Backup Server", redfish: "Hardware (Redfish)", m365: "Microsoft 365", unifi: "UniFi-Konsole", opnsense: "OPNsense" };
const TYPE_ICONS = { __proto__: null, proxmox: "server", agent: "desktop", snmp: "signal", nut: "bolt", net: "globe", veeam: "archive", pbs: "archive", redfish: "cpu", m365: "apps", unifi: "signal", opnsense: "shield" };
// device states (as the containers report them)
const STATES = { __proto__: null, ok: ["OK", "green"], info: ["Info", "blue"], warn: ["Warnung", "amber"], crit: ["Kritisch", "rose"], unknown: ["Unbekannt", ""], maintenance: ["Wartung", "blue"], disabled: ["Deaktiviert", ""] };
const RANK = { __proto__: null, ok: 0, disabled: 0, maintenance: 0, info: 1, unknown: 2, warn: 3, crit: 4 };
// "info" (an update is available) is a state of checks only, devices count it as OK.
const DEV_STATES = Object.entries(STATES).filter(([k]) => k !== "info");
const statePill = (s, dot = true) => { const [l, t] = STATES[s] || STATES.unknown; return pill(l, t, dot); };
const sevPill = (s) => (s === "crit" ? pill("Kritisch", "rose") : pill("Warnung", "amber"));
// instance states (see model.State*)
const ISTATES = {
  offline: ["Nicht erreichbar", "rose"], crit: ["Kritisch", "rose"], warn: ["Warnung", "amber"], ok: ["OK", "green"],
  unknown: ["Unbekannt", ""], new: ["Wartet auf Daten", "blue"], maintenance: ["Wartung", "blue"], disabled: ["Deaktiviert", ""],
};
const IRANK = { offline: 4, crit: 3, warn: 2, unknown: 1, new: 1, ok: 0, maintenance: 0, disabled: -1 };
const ISDOT = { offline: "error", crit: "error", warn: "warning", ok: "ok", maintenance: "blue", new: "blue", unknown: "", disabled: "" };
const iPill = (s, dot = true) => { const [l, t] = ISTATES[s] || ISTATES.unknown; return pill(l, t, dot, s === "offline"); };
const byIState = (a, b) => (IRANK[b.state] ?? 0) - (IRANK[a.state] ?? 0) || byName(a, b);
const MODE_LABELS = { push: "Push", pull: "Abruf" };
const devState = (d) => (d.enabled === false ? "disabled" : d.maintenance ? "maintenance" : ["ok", "warn", "crit", "unknown"].includes(d.state) ? d.state : "unknown");

function checksSummary(c) {
  if (!c) return '<span class="muted">—</span>';
  const n = { ok: int(c.ok), warn: int(c.warn), crit: int(c.crit), unknown: int(c.unknown) };
  const parts = [];
  if (n.crit) parts.push(`<span class="cs-crit">${n.crit} Kritisch</span>`);
  if (n.warn) parts.push(`<span class="cs-warn">${n.warn} ${n.warn === 1 ? "Warnung" : "Warnungen"}</span>`);
  if (n.unknown) parts.push(`<span class="cs-unk">${n.unknown} Unbekannt</span>`);
  parts.push(`<span class="cs-ok">${n.ok} OK</span>`);
  return parts.join(" · ");
}

// countBar: stacked bar of the device states of an instance.
function countBar(c) {
  c = c || {};
  const parts = [["crit", "rose"], ["warn", "amber"], ["unknown", "gray"], ["maintenance", "blue"], ["ok", "green"]].map(([k, t]) => [k, t, int(c[k])]).filter(([, , n]) => n > 0);
  const sum = parts.reduce((a, [, , n]) => a + n, 0) || 1;
  const title = parts.map(([k, , n]) => `${n} ${STATES[k][0]}`).join(", ");
  return `<div class="cbar" title="${esc(title)}" role="img" aria-label="${esc(title || "Keine Geräte")}">${parts.map(([, t, n]) => `<span class="cb-${t}" style="width:${(100 * n / sum).toFixed(2)}%"></span>`).join("")}</div>`;
}

// monUrl: address of an instance's PK95 Monitoring UI for links. In the public demo the customers
// are made up, so links lead to the configured monitoring demo or are left out ("").
const monUrl = (url) => (state.pub ? state.pub.monitoring_url : url) || "";
// containerLink: link into the PK95 Monitoring UI of an instance (new tab).
const containerLink = (to, path, html, cls = "", url = monUrl(to)) => (url ? `<a class="${cls}" href="${esc(url.replace(/\/+$/, "") + (state.pub ? "/" : path || "/"))}" target="_blank" rel="noopener noreferrer">${html}</a>` : cls ? `<span class="${cls}">${html}</span>` : html);

// ---------- state, router ----------
const state = { user: null, role: "", setup: false, passkeys: false, expired: false, version: "", name: "", demo: false, pub: null, ov: null, ovAt: 0 };
let pageTimer = null;
let pageToken = 0;

// ---------- roles ----------
// The server decides what an account may do (routeRole in internal/api/users.go). Here the UI only
// leaves out what would be refused: pages by "role" in NAV, buttons by their selectors in
// style.css ("roles"), which go by the role on <body>.
const ROLE_NAMES = { admin: "Administrator", operator: "Bediener", viewer: "Nur lesen" };
const ROLE_RANK = { viewer: 1, operator: 2, admin: 3 };
const ROLE_HELP = {
  admin: "Darf alles: Kunden, Schwellwerte, Fernseher, Einstellungen, Sicherungen und Benutzer.",
  operator: "Für den Alltag: Wartung setzen, jetzt abrufen und Dashboards bauen. Keine Kunden anlegen, keine Einstellungen.",
  viewer: "Sieht Kunden, Geräte, Alarme und Dashboards, ändert nichts.",
};
const can = (role) => (ROLE_RANK[state.role] || 0) >= ROLE_RANK[role];
const roleOptions = () => Object.keys(ROLE_HELP).map((k) => [k, ROLE_NAMES[k], ROLE_HELP[k]]);

const NAV = [
  { path: "/", label: "Übersicht", icon: "home" },
  { head: "Überwachung" },
  { path: "/instances", label: "Kunden", icon: "apps" },
  { path: "/devices", label: "Geräte", icon: "server" },
  { path: "/alerts", label: "Alarme", icon: "bell" },
  { path: "/events", label: "Ereignisse", icon: "list" },
  { path: "/dashboards", label: "Dashboards", icon: "chart" },
  { path: "/screens", label: "Fernseher", icon: "desktop", role: "admin" },
  { head: "Einrichtung" },
  { path: "/thresholds", label: "Schwellwerte", icon: "pulse" },
  { path: "/settings", label: "Einstellungen", icon: "cog" },
];

function go(path) {
  if (location.pathname + location.search + location.hash !== path) history.pushState({}, "", path);
  document.body.classList.remove("menu-open");
  render();
  window.scrollTo(0, 0);
}
window.addEventListener("popstate", render);
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-go]");
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); go(a.getAttribute("href")); return; }
  // table rows with data-href open their page (links and buttons inside keep their own action)
  const tr = e.target.closest("tr[data-href]");
  if (tr && !e.target.closest("a, button, input, select, label") && e.button === 0) {
    if (e.metaKey || e.ctrlKey) window.open(tr.dataset.href, "_blank"); else go(tr.dataset.href);
  }
});

const isDark = () => { const r = document.documentElement; return r.getAttribute("data-theme") ? r.getAttribute("data-theme") === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };
function setTheme() {
  const next = isDark() ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  lsSet("pk95zen-theme", next);
  qsa("[data-theme-icon]").forEach((el) => el.innerHTML = themeIcon());
}
const themeIcon = () => icon(isDark() ? "sun" : "moon");

function shell() {
  const cur = location.pathname;
  const nav = NAV.filter((n) => !n.role || can(n.role)).map((n) => (n.path === "/settings" && !can("admin") ? { ...n, label: "Mein Konto", icon: "user" } : n));
  document.body.dataset.role = state.role;
  document.body.classList.toggle("collapsed", lsGet("pk95zen-menu") === "collapsed");
  app.innerHTML = `
    <nav class="topbar">
      <div class="left">
        <button class="bar-btn mobile-only" type="button" data-menu aria-label="Seitenleiste öffnen">${icon("menu")}</button>
        <button class="bar-btn desk-only" type="button" data-collapse aria-label="Menü ein- oder ausklappen" title="Menü ein- oder ausklappen">${icon("menu")}</button>
        <a href="/" data-go class="brand"><img src="/logo.svg" alt=""><span>PK95 Zentrale</span></a>
        <span class="tag inst-tag" data-inst ${state.name ? "" : "hidden"}>${esc(state.name)}</span>
        ${state.demo ? `<span class="tag" title="Simulierte Kunden-Container">Demo</span>` : ""}
      </div>
      <div class="right">
        <a class="bar-btn alert-ind" href="/alerts" data-go data-alert-ind title="Aktive Alarme" aria-label="Aktive Alarme">${icon("bell")}<span class="alert-count" hidden></span></a>
        <button class="bar-btn" type="button" data-theme-icon title="Zwischen hellem und dunklem Erscheinungsbild wechseln" aria-label="Erscheinungsbild wechseln">${themeIcon()}</button>
        <span class="user-chip"><span class="avatar">${esc((state.user || "?").slice(0, 2))}</span><span class="uname"${can("admin") ? "" : ` title="Rolle: ${esc(ROLE_NAMES[state.role] || state.role)}"`}>${esc(state.user)}</span></span>
        <button class="bar-btn" type="button" data-logout title="Abmelden" aria-label="Abmelden">${icon("logout")}</button>
      </div>
    </nav>
    <div class="scrim" data-scrim></div>
    <aside class="sidebar" aria-label="Seitenleiste">
      <ul class="nav-list">
        ${nav.map((n) => n.head ? `<li class="nav-head">${esc(n.head)}</li>` :
          `<li><a class="nav-link" href="${n.path}" data-go ${cur === n.path || (n.path !== "/" && cur.startsWith(n.path)) ? 'aria-current="page"' : ""}>${icon(n.icon)}<span>${esc(n.label)}</span></a></li>`).join("")}
      </ul>
      <a href="/settings" data-go class="side-foot" style="text-decoration:none">PK95 Zentrale v${esc(state.version)}</a>
    </aside>
    <main>${state.pub ? `<div class="demo-banner" role="note">${icon("info")}<span><b>Demo</b>: Alle Daten sind Beispieldaten, nichts davon ist echt. Du kannst alles ansehen, Speichern und Ändern ist gesperrt.</span></div>` : ""}<div class="wrap" id="page"></div></main>`;
  qs("[data-menu]").onclick = () => document.body.classList.toggle("menu-open");
  qs("[data-scrim]").onclick = () => document.body.classList.remove("menu-open");
  qs("[data-collapse]").onclick = () => {
    const c = !document.body.classList.contains("collapsed");
    document.body.classList.toggle("collapsed", c);
    lsSet("pk95zen-menu", c ? "collapsed" : "open");
  };
  qs("[data-theme-icon]").onclick = setTheme;
  qs("[data-logout]").onclick = signOut;
  drawAlertInd();
  pollOverview();
}

function setName(name) {
  state.name = name || "";
  const t = qs("[data-inst]");
  if (t) { t.textContent = state.name; t.hidden = !state.name; }
  document.title = state.name ? `${state.name} – PK95 Zentrale` : "PK95 Zentrale";
}
const setTitle = (t) => { document.title = `${t} – PK95 Zentrale`; };

// ---------- overview polling and alert indicator ----------
let ovTimer = null;
async function loadOverview() {
  const r = await GET("/api/overview");
  state.ov = r; state.ovAt = Date.now();
  drawAlertInd();
  return r;
}
async function pollOverview() {
  clearTimeout(ovTimer);
  if (!state.user || !qs("[data-alert-ind]")) return;
  if (Date.now() - state.ovAt > 10000) { try { await loadOverview(); } catch (e) { /* keep last state */ } }
  ovTimer = setTimeout(pollOverview, 15000);
}
// The bell counts what needs attention: unreachable instances and unacknowledged alerts.
function drawAlertInd() {
  const a = qs("[data-alert-ind]");
  if (!a) return;
  const ov = state.ov || {};
  const alerts = (ov.alerts || []).filter((x) => !x.acked_by);
  const offline = int((ov.counts || {}).offline);
  const crit = alerts.filter((x) => x.severity === "crit").length + offline;
  const n = alerts.length + offline;
  a.classList.toggle("crit", crit > 0);
  a.classList.toggle("warn", !crit && n > 0);
  const c = qs(".alert-count", a);
  c.hidden = !n; c.textContent = n > 99 ? "99+" : String(n);
  const t = n ? [offline ? `${offline} ${offline === 1 ? "Kunde" : "Kunden"} nicht erreichbar` : "", alerts.length ? `${alerts.length} offene ${alerts.length === 1 ? "Alarm" : "Alarme"}` : ""].filter(Boolean).join(", ") : "Keine offenen Alarme";
  a.title = t; a.setAttribute("aria-label", t);
}

function pageHead(title, sub = "", actions = "", back = null) {
  return `<div class="page-head"><div style="min-width:0">${back ? `<a class="back" href="${back[0]}" data-go>${icon("back")}${esc(back[1])}</a>` : ""}<h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ""}</div>${actions ? `<div class="actions">${actions}</div>` : ""}</div>`;
}
const empty = (title, text = "", action = "", ic = "archive") => `<div class="empty">${icon(ic)}${title ? `<b>${esc(title)}</b>` : ""}${text ? `<p>${text}</p>` : ""}${action}</div>`;
const callout = (tone, title, text, actions = "") => `<div class="callout ${tone}"><div class="ct"><div class="ch">${esc(title)}</div><div class="cb">${text}</div></div>${actions ? `<div class="flex">${actions}</div>` : ""}</div>`;

const PAGES = {};
// pages with charts draw them again when the window changes (onResize, see checks.js)
let resizeTimer = 0;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (onResize) onResize(); }, 150); });

function route(p) {
  if (PAGES[p]) return PAGES[p];
  if (/^\/instances\/[^/]+$/.test(p)) return PAGES["/instances/:id"];
  if (/^\/instances\/[^/]+\/devices\/[^/]+$/.test(p)) return PAGES["/instances/:id/devices/:dev"];
  if (/^\/instances\/[^/]+\/devices\/[^/]+\/checks\/[^/]+$/.test(p)) return PAGES["/instances/:id/devices/:dev/checks/:key"];
  if (/^\/dashboards\/[^/]+$/.test(p)) return PAGES["/dashboards"];
  return PAGES["/"];
}

function noAccess(el, title, role) {
  el.innerHTML = pageHead(title) + empty("Dafür fehlen dir die Rechte", `Nötig ist die Rolle „${ROLE_NAMES[role]}“.`, `<a class="btn" href="/" data-go>Zur Übersicht</a>`, "shield");
}

async function render() {
  if (location.pathname === "/screen") return screenPage(); // a TV, without an account (boards.js)
  clearTimeout(pageTimer);
  pageToken++;
  onResize = null;
  if (!state.user) {
    try {
      const s = await GET("/api/session");
      state.setup = s.setup; state.version = s.version || ""; state.user = s.user || null; state.role = s.role || ""; state.passkeys = !!s.passkeys; state.demo = !!s.demo; state.pub = s.public_demo || null;
      setName(s.name);
    } catch (e) {
      app.innerHTML = `<div class="sheet-page"><div class="sheet"><div class="sheet-body">${esc(e.message)}</div></div></div>`;
      return;
    }
  }
  if (!state.user) { clearTimeout(ovTimer); state.ov = null; state.ovAt = 0; document.body.classList.remove("collapsed"); return state.setup ? setupPage() : loginPage(); }
  const tv = /^\/tv\/([^/]+)$/.exec(location.pathname);
  if (tv) return screenPage(decodeURIComponent(tv[1]));
  if (!qs(".topbar")) shell();
  else {
    qsa(".nav-link").forEach((a) => {
      const p = a.getAttribute("href");
      const on = location.pathname === p || (p !== "/" && location.pathname.startsWith(p));
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    setName(state.name);
  }
  const el = qs("#page");
  const token = pageToken;
  const here = NAV.find((n) => n.role && location.pathname.startsWith(n.path));
  if (here && !can(here.role)) return noAccess(el, here.label, here.role);
  try { await route(location.pathname)(el, token); }
  catch (e) { if (token === pageToken) el.innerHTML = pageHead("Fehler") + callout("red", "Die Seite konnte nicht geladen werden", esc(e.message)); }
}

// every re-runs fn every ms while the page is shown (stops on navigation via pageToken).
function every(ms, token, fn) {
  if (token !== pageToken) return;
  const tick = async () => {
    if (token !== pageToken) return;
    try { await fn(); } catch (e) { /* keep last view */ }
    if (token === pageToken) pageTimer = setTimeout(tick, ms);
  };
  pageTimer = setTimeout(tick, ms);
}

// ---------- passkeys (WebAuthn) ----------
// passkeyProblem explains why passkeys cannot work on this address or in this browser ("" = they can).
function passkeyProblem() {
  const h = location.hostname;
  if (/^[\d.]+$/.test(h) || h.startsWith("[")) return `Passkeys brauchen einen Hostnamen. Diese Seite ist über eine IP-Adresse geöffnet (${h}); rufe sie über ihren Namen auf, z. B. https://zentrale.example.de.`;
  if (!window.isSecureContext) return "Passkeys funktionieren nur über HTTPS. Diese Seite ist über HTTP geöffnet.";
  if (!window.PublicKeyCredential || !navigator.credentials) return "Dieser Browser unterstützt keine Passkeys.";
  return "";
}
// The API carries binary values as base64url. (PublicKeyCredential.toJSON and parse…FromJSON do the
// same, but are missing in older browsers and broken by some password managers.)
const b64uEnc = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uDec = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const credList = (list) => (list || []).map((c) => ({ ...c, id: b64uDec(c.id) }));
const credBase = (c, response) => ({ id: c.id, rawId: b64uEnc(c.rawId), type: c.type, clientExtensionResults: {}, response });
async function passkeyCreate(o) {
  const c = await navigator.credentials.create({ publicKey: { ...o, challenge: b64uDec(o.challenge), user: { ...o.user, id: b64uDec(o.user.id) }, excludeCredentials: credList(o.excludeCredentials) } }).catch(passkeyFail);
  const r = c.response;
  return credBase(c, { clientDataJSON: b64uEnc(r.clientDataJSON), attestationObject: b64uEnc(r.attestationObject), transports: r.getTransports ? r.getTransports() : [] });
}
async function passkeyGet(o) {
  const c = await navigator.credentials.get({ publicKey: { ...o, challenge: b64uDec(o.challenge), allowCredentials: credList(o.allowCredentials) } }).catch(passkeyFail);
  const r = c.response;
  return credBase(c, { clientDataJSON: b64uEnc(r.clientDataJSON), authenticatorData: b64uEnc(r.authenticatorData), signature: b64uEnc(r.signature), userHandle: r.userHandle ? b64uEnc(r.userHandle) : "" });
}
// passkeyFail turns the browser's error into a German one.
function passkeyFail(e) {
  if (/certificate/i.test(e.message || "")) throw new Error("Der Browser vertraut dem Zertifikat dieser Seite nicht und lässt deshalb keine Passkeys zu.");
  throw new Error({
    NotAllowedError: "Abgebrochen, oder es wurde kein passender Passkey gefunden.",
    AbortError: "Abgebrochen.",
    InvalidStateError: "Auf diesem Gerät oder in diesem Passwortmanager gibt es schon einen Passkey für dieses Konto.",
    SecurityError: "Der Browser lässt Passkeys für diese Adresse nicht zu.",
    NotSupportedError: "Dieses Gerät unterstützt keine passenden Passkeys.",
  }[e.name] || `Der Browser meldet einen Fehler: ${e.message || e.name}`);
}
// deviceName suggests a name for a new passkey.
const deviceName = () => ([[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows-PC"], [/Mac/, "Mac"], [/Linux/, "Linux-PC"]].find(([re]) => re.test(navigator.userAgent)) || [0, ""])[1];

// ---------- login & setup ----------
// The drawing next to the card (from 1024 px on, the theme shows one of the two). Both files are
// copied unchanged from the UI kit of PK95 Core (ui-kit/dist/plans).
const PLAN = ["zentrale", "zentrale-dark"].map((f) => `<img class="plan" src="/plans/${f}.svg" alt="" loading="lazy" width="760" height="596">`).join("");
function sheet(title, body, foot) {
  return `<div class="sheet-page"><div class="sheet-grid"></div>
    <button class="bar-btn sheet-theme" type="button" data-theme-icon aria-label="Erscheinungsbild wechseln">${themeIcon()}</button>
    <div class="sheet"><div class="sheet-strip"><span>${esc(title)}</span><span>v${esc(state.version)}</span></div>
    <div class="sheet-body"><h1 class="sheet-brand"><img src="/logo.svg" alt=""><span>PK95 Zentrale</span></h1>${state.name ? `<p class="muted" style="margin:-20px 0 24px">${esc(state.name)}</p>` : ""}${body}</div>
    ${foot ? `<div class="sheet-foot">${foot}</div>` : ""}</div>${PLAN}</div>`;
}
function loginPage() {
  app.innerHTML = sheet("Anmeldung", `<form novalidate>
      ${state.expired ? callout("yellow", "Abgemeldet", "Die Anmeldung ist abgelaufen. Nach dem Anmelden geht es auf dieser Seite weiter.") : ""}
      <div class="form-error" hidden></div>
      ${state.pub ? `<p class="demo-login">Demo-Modus: Benutzer <b>${esc(state.pub.user)}</b>, Passwort <b>${esc(state.pub.password)}</b></p>` : ""}
      ${field({ name: "username", label: "Benutzername", autocomplete: "username" })}
      ${field({ name: "password", label: "Passwort", type: "password", autocomplete: "current-password" })}
      <button class="btn block" type="submit">Anmelden</button>${passkeyLogin()}
      ${state.pub ? "" : `<details class="forgot"><summary>Passwort vergessen?</summary>
        <p>Ein Administrator setzt dir unter <b>Einstellungen → Benutzer</b> ein neues.</p>
        <p>Kommt kein Administrator mehr hinein, hilft dieser Befehl auf dem Docker-Host. Er zeigt ein neues Passwort an:</p>
        <code class="mono">docker exec &lt;Container&gt; pk95zentrale reset-password &lt;Benutzername&gt;</code></details>`}</form>`, "Das PK95 Monitoring aller deiner Kunden an einem Ort.");
  qs("[data-theme-icon]").onclick = setTheme;
  const form = qs("form");
  qs("input", form).focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formValues(form);
    try { const r = await POST("/api/login", v); if (r.totp) totpLogin(r.ticket, v.username); else signedIn(r, v.username); }
    catch (err) { showErrors(form, err); }
  };
  const pk = qs("[data-passkey]", form);
  if (pk) pk.onclick = async () => {
    pk.disabled = true;
    showErrors(form, null);
    try {
      const b = await POST("/api/login/passkey/begin");
      const r = await POST("/api/login/passkey", { id: b.id, credential: await passkeyGet(b.options) });
      signedIn(r.user);
    } catch (err) { showErrors(form, err); }
    finally { pk.disabled = false; }
  };
}
// totpLogin is the second step of a password sign-in with two-factor sign-in: the code from the
// app or a recovery code. A ticket that ran out goes back to the password.
function totpLogin(ticket, name) {
  app.innerHTML = sheet("Anmeldung", `<form novalidate>
      <p class="muted" style="font-size:14px;margin-top:0">Gib den Code aus deiner Authenticator-App ein.</p>
      <div class="form-error" hidden></div>
      ${field({ name: "code", label: "Code", mono: true, autocomplete: "one-time-code", placeholder: "123456", hint: "Telefon nicht zur Hand? Dann einen deiner Wiederherstellungscodes." })}
      <button class="btn block" type="submit">Anmelden</button>
      <button class="btn gray block" type="button" data-back>Zurück</button></form>`);
  qs("[data-theme-icon]").onclick = setTheme;
  const form = qs("form");
  qs("input", form).focus();
  qs("[data-back]", form).onclick = () => loginPage();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = qs('button[type="submit"]', form);
    btn.disabled = true;
    try {
      const r = await POST("/api/login/totp", { ticket, code: formValues(form).code });
      signedIn(r, name);
      if (r.recovery_left !== undefined) toast(`Mit einem Wiederherstellungscode angemeldet, noch ${r.recovery_left} übrig. Neue gibt es unter „Konto“.`, r.recovery_left <= 3 ? "error" : "ok");
    } catch (err) {
      if (err.status === 401) { loginPage(); showErrors(qs("form"), err); } else showErrors(form, err);
    } finally { btn.disabled = false; }
  };
}
// passkeyLogin is the passkey part of the login page: nothing while no passkey exists, the reason
// instead of the button where the browser cannot use them.
function passkeyLogin() {
  if (!state.passkeys) return "";
  const problem = passkeyProblem();
  return problem ? `<p class="hint sheet-hint">${esc(problem)}</p>`
    : `<div class="sheet-or"><span>oder</span></div><button class="btn gray block" type="button" data-passkey>${icon("key")} Mit Passkey anmelden</button>`;
}

function setupPage() {
  app.innerHTML = sheet("Ersteinrichtung", `<form novalidate>
      <p class="muted" style="font-size:14px">Willkommen! Den <b>Einrichtungscode</b> findest du im Protokoll des Containers: <code>docker logs &lt;container&gt;</code> (bei Docker Compose: <code>docker compose logs</code>).</p>
      <div class="form-error" hidden></div>
      ${field({ name: "code", label: "Einrichtungscode", placeholder: "ABCD-EFGH", mono: true })}
      ${field({ name: "username", label: "Benutzername für dich", value: "admin", autocomplete: "username" })}
      ${field({ name: "password", label: "Passwort", type: "password", hint: "Mindestens 10 Zeichen.", autocomplete: "new-password" })}
      <button class="btn block" type="submit">Konto anlegen und starten</button>
      <div class="sheet-or"><span>oder</span></div><button class="btn gray block" type="button" data-restore>${icon("refresh")} Sicherung wiederherstellen</button></form>`, "Danach trägst du deine Kunden mit ihren PK95-Monitoring-Containern ein.");
  qs("[data-theme-icon]").onclick = setTheme;
  const form = qs("form");
  qs("input", form).focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formValues(form);
    try { const r = await POST("/api/setup", v); state.setup = false; history.replaceState({}, "", "/"); signedIn(r, v.username); }
    catch (err) { showErrors(form, err); }
  };
  qs("[data-restore]", form).onclick = () => setupRestore(formValues(form).code);
}

// setupRestore puts a backup into a new installation, with its accounts and its certificate.
function setupRestore(code) {
  app.innerHTML = sheet("Sicherung wiederherstellen", `<form novalidate>
      <p class="muted" style="font-size:14px">Spielt eine Sicherung samt Benutzern und Zertifikat in diese neue Installation ein. Danach meldest du dich mit deinem bisherigen Konto an.</p>
      <div class="form-error" hidden></div>
      ${field({ name: "code", label: "Einrichtungscode", placeholder: "ABCD-EFGH", mono: true, value: code })}
      ${field({ name: "file", label: "Sicherungsdatei", type: "file" })}
      ${field({ name: "file_password", label: "Passwort der Datei", type: "password", hint: "Leer lassen, wenn die Datei direkt aus dem Ordner backups stammt." })}
      <button class="btn block" type="submit">Wiederherstellen</button>
      <button class="btn gray block" type="button" data-back>Zurück</button></form>`);
  qs("[data-theme-icon]").onclick = setTheme;
  const form = qs("form");
  qs("[data-back]", form).onclick = () => setupPage();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = qs('button[type="submit"]', form), v = formValues(form);
    btn.disabled = true;
    try { await restoreCall(() => uploadForm("/api/setup/restore", { code: v.code, file_password: v.file_password }, qs('[name="file"]', form).files[0])); }
    catch (err) { btn.disabled = false; showErrors(form, err); }
  };
}

// ---------- shared building blocks ----------
const SEV = { info: ["Info", "blue"], warning: ["Warnung", "amber"], critical: ["Kritisch", "rose"] };
const instHref = (id, tab) => `/instances/${enc(id)}${tab ? "#" + tab : ""}`;
const evDot = (sev) => ({ critical: "error", warning: "warning" }[sev] || "ok");

function eventItem(ev) {
  const href = ev.instance_id ? instHref(ev.instance_id) : "/events";
  return `<a class="row ev-item" href="${href}" data-go title="${esc(ev.body || "")}"><span class="sdot ${evDot(ev.severity)}"></span><div class="grow"><div class="title">${esc(ev.title)}</div><div class="t-sub">${esc(ev.source)} · ${esc(fmtAgo(ev.ts))}</div></div></a>`;
}
function eventRow(ev) {
  const [l, t] = SEV[ev.severity] || SEV.info;
  const src = ev.instance_id ? `<a href="${instHref(ev.instance_id)}" data-go><b>${esc(ev.source)}</b></a>` : `<b>${esc(ev.source)}</b>`;
  return `<div class="row"><span class="when" title="${fmtTime(ev.ts, true)}">${fmtTime(ev.ts)}</span>${pill(l, t)}<div class="grow"><div class="title">${src}: ${esc(ev.title)}</div>${ev.body ? `<div class="body">${esc(ev.body)}</div>` : ""}</div></div>`;
}

// alertRow: one active alert of an instance (Übersicht, Alarme).
function alertRow(a, withInstance = true) {
  return `<div class="row al-row"><span class="al-sev">${sevPill(a.severity)}</span><div class="grow">
      <div class="title">${withInstance ? `<a href="${instHref(a.instance_id, "alerts")}" data-go><b>${esc(a.instance_name)}</b></a> · ` : ""}${a.device_id ? deviceLink(a.instance_id, a.device_id, esc(a.device_name)) : esc(a.device_name)}${a.check_name ? " · " + alertCheck(a) : ""}</div>
      ${a.message ? `<div class="body">${esc(a.message)}</div>` : ""}
      <div class="t-sub" title="Seit ${esc(fmtTime(a.started, true))}">${esc(fmtSince(a.started))}${a.acked_by ? ` · quittiert von ${esc(a.acked_by)}` : ""}</div></div></div>`;
}

const agoShort = (ts) => fmtAgo(ts).replace(/^vor /, "");

// instCard: status card of an instance (Übersicht).
function instCard(r) {
  const st = r.state;
  const devs = int(r.devices);
  let msg = "";
  if (r.raw === "offline") msg = r.last_seen ? `Keine Daten seit ${esc(agoShort(r.last_seen))}${r.error ? " – " + esc(r.error) : ""}` : esc(r.error || "Nicht erreichbar.");
  else if (st === "new") msg = r.error ? esc(r.error) : "Noch keine Zusammenfassung empfangen.";
  else if ((r.problems || []).length) msg = r.problems.slice(0, 2).map(esc).join("<br>") + (r.problems.length > 2 ? `<br><span class="muted">+ ${r.problems.length - 2} weitere</span>` : "");
  const cls = { offline: "crit", new: "unknown" }[st] || st;
  return `<a class="dev-card inst-card st-${esc(cls)}" href="${instHref(r.id)}" data-go>
    <div class="dc-head"><span class="dc-ic" title="${esc(MODE_LABELS[r.mode] || r.mode)}">${icon(r.mode === "pull" ? "download" : "sync")}</span>
      <div class="grow"><div class="dc-name">${esc(r.name)}</div><div class="dc-host">${devs ? `${devs} ${devs === 1 ? "Gerät" : "Geräte"}` : "—"}${int(r.alerts) ? ` · ${int(r.alerts)} ${int(r.alerts) === 1 ? "Alarm" : "Alarme"}` : ""}</div></div>${iPill(st)}</div>
    ${msg ? `<div class="dc-msg">${msg}</div>` : ""}
    ${devs ? countBar(r.counts) : ""}
    <div class="dc-foot"><span>${r.version ? "v" + esc(r.version) + " · " : ""}${esc(MODE_LABELS[r.mode] || r.mode)}</span><span title="Letzte Zusammenfassung ${esc(fmtTime(r.last_seen, true))}">${esc(fmtAgo(r.last_seen))}</span></div></a>`;
}

// timelineBar: state segments of an instance (GET /api/instances/{id} → timeline).
const TL_COLORS = { ok: "green", warn: "amber", crit: "rose", offline: "red", unknown: "gray", new: "gray", maintenance: "blue", disabled: "gray" };
function timelineBar(segs, from, to) {
  const span = Math.max(1, to - from);
  const days = [];
  for (let d = new Date(from * 1000); d.getTime() / 1000 <= to; d.setDate(d.getDate() + 1)) {
    const m = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000;
    if (m >= from) days.push(m);
  }
  return `<div class="tl" role="img" aria-label="Zustandsverlauf der letzten 7 Tage">
    <div class="tl-bar">${(segs || []).map((s) => {
      const l = (100 * (s.from - from)) / span, w = (100 * (s.to - s.from)) / span;
      return `<span class="tl-seg tl-${TL_COLORS[s.state] || "gray"}" style="left:${l.toFixed(3)}%;width:${Math.max(w, 0.15).toFixed(3)}%" title="${esc((ISTATES[s.state] || ISTATES.unknown)[0])}: ${esc(fmtTime(s.from))} – ${esc(fmtTime(s.to))} (${esc(fmtDur(s.from, s.to))})"></span>`;
    }).join("")}</div>
    <div class="tl-axis">${days.map((m) => `<span style="left:${((100 * (m - from)) / span).toFixed(2)}%">${new Date(m * 1000).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}</span>`).join("")}</div></div>`;
}
const fmtAvail = (v) => (isNum(v) && v >= 0 ? (v >= 99.995 ? "100" : fmtNum(v, v >= 99 ? 2 : 1)) + NNBSP + "%" : "—");
const availCls = (v) => (!isNum(v) || v < 0 || v >= 99.9 ? "" : v >= 99 ? "cs-warn" : "cs-crit");

// ---------- overview ----------
const TILES = [
  ["offline", "signal", "Nicht erreichbar", "red"], ["crit", "x", "Kritisch", "red"], ["warn", "warn", "Warnung", "amber"],
  ["ok", "check", "OK", "green"], ["maintenance", "wrench", "Wartung", "blue"], ["new", "clock", "Wartet auf Daten", ""],
];

PAGES["/"] = async (el, token) => {
  const draw = async (fresh) => {
    const r = fresh || Date.now() - state.ovAt > 5000 || !state.ov ? await loadOverview() : state.ov;
    if (token !== pageToken) return;
    const list = r.instances || [], alerts = r.alerts || [], c = r.counts || {}, dv = r.devices || {};
    const head = (sub) => pageHead("Übersicht", sub, `<button class="btn gray" type="button" data-refresh>${icon("refresh")} Aktualisieren</button><button class="btn" type="button" data-add data-adm>${icon("plus")} Kunden hinzufügen</button>`);
    if (!list.length) {
      el.innerHTML = `<div class="dash">` + head("Noch kein Kunde eingetragen.") +
        empty("Noch keine Kunden", "Jeder Kunde hat seinen eigenen PK95-Monitoring-Container. Trag sie hier ein: Die Zentrale zeigt dann alle Kunden, Geräte und Alarme zusammen und meldet, wenn ein Container schweigt.",
          `<div class="flex" style="justify-content:center;margin-top:8px"><button class="btn" type="button" data-add2 data-adm>${icon("plus")} Kunden hinzufügen</button></div>`, "apps") +
        `<div class="panel"><div class="panel-head"><div class="panel-title">So kommen die Daten an</div></div><ol class="steps">
          <li><span><b>Push (empfohlen)</b> – der Container schickt seine Zusammenfassung selbst, auch hinter einer Firewall beim Kunden. Kunden hier anlegen, dann im Container unter <i>Einstellungen → Schnittstellen → Zentrale</i> die angezeigte URL und den Token eintragen.</span></li>
          <li><span><b>Abruf</b> – die Zentrale holt die Zusammenfassung über die API des Containers. Im Container unter <i>Einstellungen → Schnittstellen</i> einen API-Token erstellen und hier mit der Adresse eintragen. Bei Abruf zeigt die Zentrale auch die einzelnen Checks eines Geräts.</span></li>
          <li><span><b>Benachrichtigungen</b> unter <a href="/settings#notify" data-go>Einstellungen</a> einrichten – die Zentrale meldet vor allem, wenn ein Container nicht mehr erreichbar ist.</span></li></ol></div></div>`;
      qsa("[data-add], [data-add2]", el).forEach((b) => b.onclick = () => instanceForm(null));
      qs("[data-refresh]", el).onclick = (e) => run(e.currentTarget, () => draw(true));
      return;
    }
    const active = list.filter((x) => x.state !== "disabled");
    const off = int(c.offline), crit = int(c.crit), warn = int(c.warn);
    const tone = off || crit ? "error" : warn ? "warning" : "ok";
    const bad = active.filter((x) => ["offline", "crit", "warn"].includes(x.state)).sort(byIState);
    const headline = tone === "ok" ? "Alles in Ordnung" : [off ? `${off} ${off === 1 ? "Kunde" : "Kunden"} nicht erreichbar` : "", crit ? `${crit} kritisch` : "", warn ? `${warn} mit Warnung` : ""].filter(Boolean).join(" · ");
    const devTotal = Object.entries(dv).filter(([k]) => k !== "disabled").reduce((a, [, n]) => a + int(n), 0);
    const open = alerts.filter((a) => !a.acked_by);
    const fact = (label, value, sub) => `<div class="hero-fact"><dt>${esc(label)}</dt><dd>${value}</dd>${sub ? `<div class="hero-fact-sub">${sub}</div>` : ""}</div>`;
    const badText = (x) => x.state === "offline" ? (x.last_seen ? `keine Daten seit ${agoShort(x.last_seen)}` : x.error || "nicht erreichbar") : (x.problems || [])[0] || ISTATES[x.state][0];
    const nGroups = (r.groups || []).length;
    const hero = `<section class="hero ${tone}" aria-live="polite">
        <div class="hero-main"><span class="hero-ic">${icon(tone === "ok" ? "check" : tone === "error" ? "x" : "warn")}</span>
          <div class="hero-text"><h2>${esc(headline)}</h2>
            ${tone === "ok" ? `<p>Alle Kunden melden sich, keine kritischen Geräte.${int(c.new) ? ` ${int(c.new)} ${int(c.new) === 1 ? "Kunde wartet" : "Kunden warten"} noch auf die erste Zusammenfassung.` : ""}</p>` :
              `<ul class="hero-list">${bad.slice(0, 6).map((x) => `<li><a href="${instHref(x.id)}" data-go><span class="sdot ${ISDOT[x.state]}"></span><span><b>${esc(x.name)}</b>: ${esc(badText(x))}</span>${icon("arrow-right")}</a></li>`).join("")}
              ${bad.length > 6 ? `<li><a href="/instances?state=bad" data-go><span class="sdot"></span><span>und ${bad.length - 6} weitere</span>${icon("arrow-right")}</a></li>` : ""}</ul>`}</div></div>
        <dl class="hero-facts">
          ${fact("Kunden", String(active.length), list.length - active.length ? `${list.length - active.length} deaktiviert` : `in ${nGroups} ${nGroups === 1 ? "Ordner" : "Ordnern"}`)}
          ${fact("Geräte", String(devTotal), `<a href="/devices?state=bad" data-go>${int(dv.crit)} kritisch · ${int(dv.warn)} Warnung</a>`)}
          ${fact("Offene Alarme", String(open.length), alerts.length - open.length ? `${alerts.length - open.length} quittiert` : open.length ? `${open.filter((a) => a.severity === "crit").length} kritisch` : "keine")}
        </dl></section>`;
    const tiles = `<div class="tiles six">${TILES.map(([k, ic, l, t]) => `<a class="tile ${int(c[k]) ? t : ""}" href="/instances?state=${k}" data-go title="Kunden mit Zustand „${l}“"><span class="ti">${icon(ic)}</span><span class="tx"><span class="tv">${int(c[k])}</span><span class="tl">${l}</span></span></a>`).join("")}</div>`;

    const groups = groupBy([...list].sort(byName), (x) => x.group || "");
    groups.sort(([a], [b]) => (a === "") - (b === "") || a.localeCompare(b, "de"));
    const groupPanels = groups.map(([g, items]) => {
      items.sort(byIState);
      const n = { bad: items.filter((x) => ["offline", "crit"].includes(x.state)).length, warn: items.filter((x) => x.state === "warn").length };
      return `<div class="panel flush"><div class="panel-head"><div class="panel-title">${esc(g || "Ohne Ordner")} <span class="muted small">${items.length}</span></div>
        <div class="actions">${n.bad ? pill(`${n.bad} kritisch`, "rose") : ""}${n.warn ? pill(`${n.warn} Warnung`, "amber") : ""}<a class="btn gray sm" href="/instances?group=${enc(g || "-")}" data-go>Liste</a></div></div>
        <div class="dev-cards">${items.map(instCard).join("")}</div></div>`;
    }).join("");

    el.innerHTML = `<div class="dash">` + head(`${state.name ? esc(state.name) + " · " : ""}Stand ${fmtTime(Math.floor(state.ovAt / 1000))} · aktualisiert sich alle 15 Sekunden`) + hero + tiles +
      `<div class="dash-cols">
        <div class="dash-col">${groupPanels}</div>
        <div class="dash-col">
          <div class="panel flush"><div class="panel-head"><div class="panel-title">Offene Alarme <span class="muted small">${open.length}</span></div><div class="actions"><a class="btn gray sm" href="/alerts" data-go>Alle</a></div></div>
            <div class="rows">${open.slice(0, 12).map((a) => alertRow(a)).join("") || `<div class="row muted">${alerts.length ? "Keine offenen Alarme – alle quittiert." : "Keine aktiven Alarme bei den Kunden."}</div>`}
            ${open.length > 12 ? `<a class="row ev-item" href="/alerts" data-go><span class="muted">und ${open.length - 12} weitere</span></a>` : ""}</div></div>
          <div class="panel flush"><div class="panel-head"><div class="panel-title">Ereignisse</div><a class="btn gray sm" href="/events" data-go>Alle</a></div>
            <div class="rows">${(r.events || []).map(eventItem).join("") || `<div class="row muted">Noch keine Ereignisse.</div>`}</div></div>
        </div></div></div>`;
    qs("[data-refresh]", el).onclick = (e) => run(e.currentTarget, () => draw(true));
    qs("[data-add]", el).onclick = () => instanceForm(null);
  };
  el.innerHTML = pageHead("Übersicht", "Lade …");
  await draw(false);
  every(15000, token, () => draw(false));
};

// ---------- instances list ----------
const IFILTERS = [["", "Alle Zustände"], ["bad", "Mit Problemen"], ["offline", "Nicht erreichbar"], ["crit", "Kritisch"], ["warn", "Warnung"], ["ok", "OK"], ["maintenance", "Wartung"], ["new", "Wartet auf Daten"], ["disabled", "Deaktiviert"]];
const stateMatch = (f, s) => !f || (f === "bad" ? ["offline", "crit", "warn"].includes(s) : f === s);

PAGES["/instances"] = async (el, token) => {
  const p = new URLSearchParams(location.search);
  const f = { q: p.get("q") || "", state: p.get("state") || "", group: p.get("group") || "" };
  let rows = [];
  const draw = () => {
    const groups = [...new Set(rows.map((x) => x.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
    const q = f.q.trim().toLowerCase();
    const list = rows.filter((x) => stateMatch(f.state, x.state) && (!f.group || (f.group === "-" ? !x.group : x.group === f.group || x.group.startsWith(f.group + "/")))
      && (!q || [x.name, x.remote, x.group, x.url].some((v) => String(v || "").toLowerCase().includes(q)))).sort(byIState);
    qs("[data-gsel]", el).innerHTML = `<option value="">Alle Ordner</option><option value="-" ${f.group === "-" ? "selected" : ""}>Ohne Ordner</option>${groups.map((g) => `<option ${g === f.group ? "selected" : ""}>${esc(g)}</option>`).join("")}`;
    qs("[data-list]", el).innerHTML = !rows.length ? empty("Noch keine Kunden", "Trag deinen ersten Kunden mit seinem PK95-Monitoring-Container ein.", `<div style="margin-top:8px"><button class="btn" type="button" data-add2 data-adm>${icon("plus")} Kunden hinzufügen</button></div>`, "apps")
      : !list.length ? empty("Keine Treffer", "Filter ändern oder zurücksetzen.", "", "search")
      : `<div class="panel flush"><div class="table-wrap"><table class="resp inst-table"><thead><tr><th>Zustand</th><th>Kunde</th><th>Geräte</th><th>Alarme</th><th title="Anteil der Zeit, in der sich der Container gemeldet hat">Erreichbar 30 T.</th><th title="Neue Alarme der letzten 30 Tage">Alarme 30 T.</th><th>Verbindung</th><th>Letzte Daten</th></tr></thead><tbody>
        ${list.map((x) => `<tr class="row-link" data-href="${instHref(x.id)}">
          <td data-l="Zustand">${iPill(x.state)}</td>
          <td data-l="Kunde"><a class="t-main" href="${instHref(x.id)}" data-go>${esc(x.name)}</a>${x.group ? ` <span class="tag">${esc(x.group)}</span>` : ""}
            <div class="t-sub">${x.raw === "offline" || x.error ? `<span class="cs-crit">${esc(x.error || "Keine Zusammenfassung mehr")}</span>` : esc((x.problems || [])[0] || (x.remote && x.remote !== x.name ? x.remote : ""))}</div></td>
          <td data-l="Geräte" class="bar-cell">${int(x.devices) ? `${countBar(x.counts)}<div class="t-sub">${checksSummary(x.counts)}</div>` : '<span class="muted">—</span>'}</td>
          <td data-l="Alarme">${int(x.alerts) ? `${int(x.crit) ? pill(`${int(x.crit)} kritisch`, "rose") : ""} ${int(x.alerts) - int(x.crit) - int(x.acked) > 0 ? pill(`${int(x.alerts) - int(x.crit) - int(x.acked)} Warnung`, "amber") : ""}${int(x.acked) ? ` <span class="muted small">${int(x.acked)} quittiert</span>` : ""}` : '<span class="muted">—</span>'}</td>
          <td data-l="Erreichbar 30 T." class="nowrap"><span class="${availCls(x.avail_30d)}">${fmtAvail(x.avail_30d)}</span></td><td data-l="Alarme 30 T.">${int(x.alerts_30d) || '<span class="muted">—</span>'}</td>
          <td data-l="Verbindung" class="nowrap">${esc(MODE_LABELS[x.mode] || x.mode)} <span class="muted small">alle ${int(x.interval)} Min.</span>${x.version ? `<div class="t-sub">v${esc(x.version)}</div>` : ""}</td>
          <td data-l="Letzte Daten" class="nowrap small" title="${esc(fmtTime(x.last_seen, true))}">${esc(fmtAgo(x.last_seen))}</td></tr>`).join("")}
      </tbody></table></div></div>`;
    const b = qs("[data-add2]", el);
    if (b) b.onclick = () => instanceForm(null);
    const qsp = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) qsp.set(k, v);
    history.replaceState({}, "", "/instances" + (qsp.toString() ? "?" + qsp : ""));
  };
  const load = async () => { const r = await GET("/api/instances?stats=1"); if (token !== pageToken) return; rows = r.instances || []; draw(); };
  el.innerHTML = pageHead("Kunden", "Jeder Kunde hat seinen eigenen PK95-Monitoring-Container. Push: der Container meldet sich selbst. Abruf: die Zentrale fragt seine API ab.", `<button class="btn" type="button" data-add data-adm>${icon("plus")} Kunden hinzufügen</button>`) +
    `<div class="filters toolbar flex" style="margin:12px"><input type="search" data-q placeholder="Suchen …" aria-label="Suchen" value="${esc(f.q)}">
      <select data-ssel aria-label="Zustand">${IFILTERS.map(([v, l]) => `<option value="${v}" ${v === f.state ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select data-gsel aria-label="Ordner"></select></div><div data-list>${loadingPanel()}</div>`;
  qs("[data-add]", el).onclick = () => instanceForm(null);
  qs("[data-q]", el).oninput = (e) => { f.q = e.target.value; draw(); };
  qs("[data-ssel]", el).onchange = (e) => { f.state = e.target.value; draw(); };
  qs("[data-gsel]", el).onchange = (e) => { f.group = e.target.value; draw(); };
  await load();
  every(15000, token, load);
};

// ---------- add / edit instance ----------
function instanceForm(inst, done) {
  const isNew = !inst;
  const v = inst || { mode: "push", interval: 0, enabled: true };
  const groups = [...new Set(((state.ov && state.ov.instances) || []).map((x) => x.group).filter(Boolean))].sort();
  return formDialog({
    title: isNew ? "Kunden hinzufügen" : `„${v.name}“ bearbeiten`, ic: isNew ? "plus" : "pencil", button: isNew ? "Hinzufügen" : "Speichern",
    text: isNew ? "Ein PK95-Monitoring-Container eines Kunden." : "",
    fields: [
      { name: "mode", label: "Wie kommen die Daten an?", type: "radio", value: v.mode, options: [
        ["push", "Push vom Container", "Der Container schickt seine Zusammenfassung selbst – geht auch hinter Firewall und NAT. Du bekommst gleich URL und Token für den Container."],
        ["pull", "Abruf durch die Zentrale", "Die Zentrale fragt die API des Containers ab (API-Token nötig). Zeigt zusätzlich die einzelnen Checks eines Geräts."]] },
      { name: "name", label: "Name", value: v.name, placeholder: "leer = Name aus dem Container", hint: "Wird beim ersten Kontakt aus dem Container übernommen, wenn leer." },
      { name: "group", label: "Ordner", value: v.group, list: "dl-groups", placeholder: "z. B. Kunden/Nord", hint: "„/“ trennt Ebenen." },
      { name: "alias", label: "Kürzel für anonyme Dashboards", value: v.alias, placeholder: v.number ? `Kunde ${int(v.number)}` : "Kunde + laufende Nummer", hint: "Steht dort statt des Namens. Nichts eintragen, was den Kunden verrät." },
      { name: "interval", label: "Intervall (Minuten)", type: "number", min: 1, max: 60, value: v.interval || "", placeholder: "Push 5, Abruf 1", hint: "Push: wie im Container eingestellt. Nach drei verpassten Intervallen (mind. 5 Min.) gilt der Kunde als nicht erreichbar." },
      { name: "url", label: "Adresse des Containers", value: v.url, mono: true, wide: true, placeholder: "https://monitor.kunde.example:8443", hint: "Basisadresse ohne /api." },
      { name: "api_token", label: "API-Token", type: "password", mono: true, wide: true, placeholder: v.has_api_token ? "unverändert" : "pk95_…", hint: "Im Container: Einstellungen → Schnittstellen → API-Token erstellen." },
      { name: "fingerprint", label: "Zertifikat-Fingerabdruck (SHA-256)", value: v.fingerprint, mono: true, wide: true, placeholder: "leer = Zertifikat muss gültig sein", hint: "Für das selbst signierte Zertifikat des Containers. „Verbindung testen“ zeigt ihn an." },
      { name: "insecure", label: "Jedes Zertifikat akzeptieren (nicht empfohlen)", type: "checkbox", value: v.insecure, wide: true },
      { type: "html", name: "probe", wide: true, html: `<div class="flex"><button class="btn gray" type="button" data-probe>${icon("signal")} Verbindung testen</button></div><div data-probe-out></div>` },
      { name: "notes", label: "Notizen", type: "textarea", value: v.notes, wide: true, rows: 2, placeholder: "Ansprechpartner, Standort, Besonderheiten …" },
      ...(isNew ? [] : [
        { name: "enabled", label: "Aktiv", type: "checkbox", value: v.enabled !== false, hint: "Deaktiviert: keine Abrufe, Push wird abgelehnt, nicht in Übersicht und Summen." },
        { name: "no_alerts", label: "Keine Benachrichtigungen der Zentrale", type: "checkbox", value: v.no_alerts, hint: "Ausfall und weitergeleitete Alarme dieses Kunden werden nur angezeigt." }]),
    ],
    extra: `<datalist id="dl-groups">${groups.map((g) => `<option value="${esc(g)}">`).join("")}</datalist>`,
    submit: async (vals) => {
      const body = { name: vals.name, alias: vals.alias, group: vals.group, notes: vals.notes, mode: vals.mode, interval: vals.interval || 0, url: vals.url, api_token: vals.api_token,
        fingerprint: vals.fingerprint, insecure: vals.insecure };
      if (!isNew) { body.enabled = vals.enabled; body.no_alerts = vals.no_alerts; }
      const r = isNew ? await POST("/api/instances", body) : await PUT(`/api/instances/${enc(v.id)}`, body);
      state.ovAt = 0;
      toast(isNew ? "Kunde angelegt." : "Gespeichert.");
      if (done) done(r.instance);
      else if (isNew) go(instHref(r.instance.id));
      if (r.token) setTimeout(() => pushSetupDialog(r.instance, r.token, r.push_url), 0);
    },
    onMount: (dlg) => {
      const pullOnly = ["url", "api_token", "fingerprint", "insecure", "probe"];
      const sync = () => {
        const mode = (qs('[name="mode"]:checked', dlg) || {}).value;
        pullOnly.forEach((n) => { const f = qs(`[data-field="${n}"]`, dlg); if (f) f.hidden = mode !== "pull"; });
      };
      qsa('[name="mode"]', dlg).forEach((x) => x.onchange = sync);
      sync();
      const out = qs("[data-probe-out]", dlg);
      qs("[data-probe]", dlg).onclick = (e) => run(e.currentTarget, async () => {
        const vals = formValues(qs("form", dlg));
        out.innerHTML = "";
        const r = await POST("/api/instances/probe", { id: v.id || "", url: vals.url, api_token: vals.api_token, fingerprint: vals.fingerprint, insecure: vals.insecure });
        const cert = r.cert;
        const certTxt = cert ? `<table class="kv mt"><tr><td>Zertifikat</td><td>${esc(cert.subject || "—")} ${cert.trusted ? pill("vertrauenswürdig", "green") : pill("selbst signiert", "amber")}</td></tr>
          <tr><td>Fingerabdruck</td><td class="mono small" style="overflow-wrap:anywhere">${esc(cert.fingerprint)}</td></tr>${cert.not_after ? `<tr><td>Gültig bis</td><td>${esc(fmtTime(cert.not_after, true))}</td></tr>` : ""}</table>` : "";
        const take = cert && !cert.trusted && cert.fingerprint !== vals.fingerprint ? `<button class="btn sm" type="button" data-take>${icon("check")} Fingerabdruck übernehmen</button>` : "";
        out.innerHTML = r.ok
          ? callout("green", "Verbindung klappt", `<b>${esc(r.instance || "PK95 Monitoring")}</b> · Version ${esc(r.version || "—")} · ${int(r.devices)} Geräte · ${int(r.alerts)} aktive Alarme${certTxt}`, take)
          : callout("red", "Keine Verbindung", esc(r.error) + certTxt, take);
        const t = qs("[data-take]", out);
        if (t) t.onclick = () => { qs('[name="fingerprint"]', dlg).value = cert.fingerprint; qs('[name="insecure"]', dlg).checked = false; t.remove(); toast("Fingerabdruck übernommen – noch einmal testen."); };
        if (r.ok && !vals.name && r.instance) qs('[name="name"]', dlg).placeholder = r.instance;
      });
    },
  });
}

// pushSetupDialog shows URL and token for the container's settings (token only once).
function pushSetupDialog(inst, token, url) {
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(url);
  const d = openDialog(`<div class="dlg-head"><span class="dlg-ic">${icon("key")}</span><div class="grow"><div class="dlg-title">Im Container eintragen</div>
      <p class="dlg-text">Im PK95 Monitoring von <b>${esc(inst.name || "diesem Kunden")}</b>: <i>Einstellungen → Schnittstellen → Zentrale</i>, „Zusammenfassung an die Zentrale senden“ einschalten und eintragen:</p></div></div>
    <div class="dlg-body">
      <div class="fl">URL der Zentrale</div>${codeBlock(url)}
      <div class="fl mt">Token</div>${codeBlock(token)}
      <div class="fl mt">Alle (Minuten)</div>${codeBlock(String(inst.interval || 5))}
      ${callout("yellow", "Token jetzt kopieren", "Er wird nur dieses eine Mal angezeigt. Verloren? Am Kunden unter „Verbindung“ einen neuen erzeugen.")}
      ${local ? callout("red", "Adresse prüfen", "Die URL zeigt auf diesen Rechner. Unter Einstellungen → Allgemein die Adresse eintragen, unter der die Container die Zentrale erreichen.") : ""}
    </div>
    <div class="dlg-foot"><button class="btn" type="button" data-close>Fertig</button></div>`);
  bindCopy(d);
  qs("[data-close]", d).onclick = () => d.close();
}

async function deleteInstance(r, done) {
  if (!(await confirmDialog({ title: `„${r.name}“ löschen?`, text: "Verlauf und gespiegelte Alarme dieses Kunden werden entfernt. Der Container selbst bleibt unverändert – dort die Zentrale ausschalten, sonst wird der Push abgelehnt." }))) return;
  await run(null, async () => { await DEL(`/api/instances/${enc(r.id)}`); state.ovAt = 0; toast("Kunde gelöscht."); if (done) done(); });
}

function maintenanceDialog(r, done) {
  const opts = [["1", "1 Stunde"], ["4", "4 Stunden"], ["24", "1 Tag"], ["72", "3 Tage"], ["168", "1 Woche"]];
  const active = r.maintenance_until > nowSec();
  formDialog({
    title: active ? "Wartung ändern" : "Wartung eintragen", ic: "wrench", button: "Speichern", cls: "",
    text: `Während der Wartung meldet die Zentrale für <b>${esc(r.name)}</b> weder Ausfälle noch weitergeleitete Alarme.${active ? ` Läuft bis ${esc(fmtTime(r.maintenance_until, true))}.` : ""}`,
    fields: [{ name: "hours", label: "Dauer ab jetzt", type: "select", value: "4", options: opts, wide: true }],
    extraButtons: active ? `<button class="btn gray" type="button" data-end>Wartung beenden</button>` : "",
    submit: async (v) => { await POST(`/api/instances/${enc(r.id)}/maintenance`, { until: nowSec() + Number(v.hours) * 3600 }); toast("Wartung eingetragen."); done(); },
    onMount: (d) => { const b = qs("[data-end]", d); if (b) b.onclick = () => run(b, async () => { await POST(`/api/instances/${enc(r.id)}/maintenance`, { until: 0 }); d.close(); toast("Wartung beendet."); done(); }); },
  });
}

// alertsTable: alerts with instance, start and duration.
function alertsTable(list, withInstance = true) {
  if (!list.length) return `<div style="padding:0 16px 16px" class="muted small">Keine Einträge.</div>`;
  return `<div class="table-wrap"><table class="resp"><thead><tr><th>Stufe</th>${withInstance ? "<th>Kunde</th>" : ""}<th>Gerät · Check</th><th>Meldung</th><th>Beginn</th><th>Dauer</th></tr></thead><tbody>
    ${list.map((a) => `<tr><td data-l="Stufe">${sevPill(a.severity)}</td>${withInstance ? `<td data-l="Kunde"><a href="${instHref(a.instance_id, "alerts")}" data-go>${esc(a.instance_name)}</a></td>` : ""}
      <td data-l="Gerät · Check"><b>${a.device_id ? deviceLink(a.instance_id, a.device_id, esc(a.device_name)) : esc(a.device_name)}</b>${a.check_name ? " · " + alertCheck(a) : ""}</td>
      <td data-l="Meldung" class="small">${esc(a.message || "")}${a.acked_by ? ` <span class="tag">quittiert von ${esc(a.acked_by)}</span>` : ""}</td>
      <td data-l="Beginn" class="nowrap small" title="${esc(fmtTime(a.started, true))}">${esc(fmtTime(a.started))}</td>
      <td data-l="Dauer" class="nowrap small">${a.ended ? esc(fmtDur(a.started, a.ended)) : pill("aktiv", a.severity === "crit" ? "rose" : "amber", true)}</td></tr>`).join("")}
  </tbody></table></div>`;
}

// ---------- instance detail ----------
const ITABS = [["overview", "Übersicht", "apps"], ["devices", "Geräte", "server"], ["alerts", "Alarme", "bell"], ["thresholds", "Schwellwerte", "pulse"], ["connection", "Verbindung", "link"]];

PAGES["/instances/:id"] = async (el, token) => {
  const id = decodeURIComponent(location.pathname.split("/")[2]);
  let data = null;
  let tab = ITABS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : "overview";
  const devFilter = { q: "", state: "" };
  const setTab = (k) => { tab = k; history.replaceState({}, "", location.pathname + (k === "overview" ? "" : "#" + k)); draw(); };

  const draw = () => {
    const { instance: inst, row: r, status: st } = data;
    const sum = st.summary || null;
    const actions = [
      monUrl(r.url) ? containerLink(r.url, "/", `${icon("external")} <span title="Nur im Netz des Kunden oder per VPN erreichbar">Monitoring öffnen</span>`, "btn gray") : "",
      inst.mode === "pull" ? `<button class="btn gray" type="button" data-pull data-op>${icon("refresh")} Jetzt abrufen</button>` : "",
      `<button class="btn gray" type="button" data-board data-op title="Dashboard für diesen Kunden, auch für den Fernseher">${icon("desktop")} Dashboard</button>`,
      `<button class="btn gray" type="button" data-maint data-op>${icon("wrench")} Wartung</button>`,
      `<button class="btn" type="button" data-edit data-adm>${icon("pencil")} Bearbeiten</button>`,
    ].join("");
    const sub = [r.remote && r.remote !== r.name ? `Im Container: ${esc(r.remote)}` : "", r.group ? esc(r.group) : "",
      `${esc(MODE_LABELS[r.mode])} alle ${int(r.interval)} Min.`, r.last_seen ? `letzte Daten ${esc(fmtAgo(r.last_seen))}` : "noch keine Daten"].filter(Boolean).join(" · ");
    let notice = "";
    if (!inst.enabled) notice = callout("", "Deaktiviert", "Keine Abrufe, Push wird abgelehnt, nicht in Übersicht und Summen.");
    else {
      if (r.state === "maintenance") notice += callout("", "Wartung", `Bis ${esc(fmtTime(r.maintenance_until, true))} keine Benachrichtigungen der Zentrale für diesen Kunden.`);
      if (r.raw === "offline") notice += callout("red", "Kunde nicht erreichbar", `${r.last_seen ? `Letzte Zusammenfassung ${esc(fmtAgo(r.last_seen))} (${esc(fmtTime(r.last_seen, true))}).` : "Noch nie Daten erhalten."} ${r.error ? esc(r.error) : inst.mode === "push" ? "Läuft der Container? Sind unter Einstellungen → Schnittstellen → Zentrale noch URL und Token eingetragen?" : ""}`);
      else if (r.error) notice += callout("yellow", "Letzter Abruf fehlgeschlagen", esc(r.error));
      if (r.raw === "new" && inst.mode === "push") notice += callout("", "Wartet auf die erste Zusammenfassung", `Im Container unter <i>Einstellungen → Schnittstellen → Zentrale</i> die URL <code>${esc(data.push_url)}</code> und den Push-Token eintragen (beginnt mit <code>${esc(inst.token_prefix || "pk95z_")}</code>). Token verloren? Unter „Verbindung“ einen neuen erzeugen.`);
    }
    const n = (k) => (k === "alerts" && int(r.alerts) ? ` <span class="seg-n">${int(r.alerts)}</span>` : k === "devices" && int(r.devices) ? ` <span class="seg-n">${int(r.devices)}</span>` : "");
    el.innerHTML = pageHead(`${esc(r.name)} ${iPill(r.state)}`, sub, actions, ["/instances", "Kunden"]) + notice +
      `<div class="tabs" role="tablist" aria-label="Bereiche">${ITABS.map(([k, l, ic]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}">${icon(ic)}${l}${n(k)}</button>`).join("")}</div>
      <div data-pane></div>`;
    qsa("[data-tab]", el).forEach((b) => b.onclick = () => setTab(b.dataset.tab));
    qs("[data-edit]", el).onclick = () => instanceForm(inst, () => load());
    qs("[data-board]", el).onclick = (e) => run(e.currentTarget, async () => {
      const mine = ((await GET("/api/dashboards")).dashboards || []).find((b) => b.scope === "instances" && b.instances.length === 1 && b.instances[0] === id);
      if (mine) go("/dashboards/" + enc(mine.id)); else await newBoard({ name: r.name, scope: "instances", instances: [id] });
    });
    qs("[data-maint]", el).onclick = () => maintenanceDialog(r, () => load());
    const pb = qs("[data-pull]", el);
    if (pb) pb.onclick = () => run(pb, async () => { try { await POST(`/api/instances/${enc(id)}/pull`); toast("Abgerufen."); } finally { await load(); } });
    const pane = qs("[data-pane]", el);
    if (tab === "overview") paneOverview(pane, r, sum);
    else if (tab === "devices") paneDevices(pane, r, sum);
    else if (tab === "alerts") paneAlerts(pane, r);
    else if (tab === "thresholds") paneThresholds(pane, inst, () => token === pageToken && pane.isConnected, load).catch(toastErr);
    else paneConnection(pane, inst, r, st);
  };

  const paneOverview = (pane, r, sum) => {
    const c = r.counts || {};
    const now = nowSec(), from = now - 7 * 86400;
    const tiles = [["crit", "x", "Kritisch", "red"], ["warn", "warn", "Warnung", "amber"], ["ok", "check", "OK", "green"], ["unknown", "info", "Unbekannt", ""], ["maintenance", "wrench", "Wartung", "blue"], ["disabled", "power", "Deaktiviert", ""]];
    const bad = ((sum && sum.devices) || []).filter((d) => ["crit", "warn"].includes(devState(d))).sort((a, b) => RANK[devState(b)] - RANK[devState(a)] || byName(a, b));
    pane.innerHTML = (sum ? `<div class="tiles six">${tiles.map(([k, ic, l, t]) => `<button type="button" class="tile ${int(c[k]) ? t : ""}" data-devstate="${k}" title="Geräte mit Zustand „${l}“"><span class="ti">${icon(ic)}</span><span class="tx"><span class="tv">${int(c[k])}</span><span class="tl">${l}</span></span></button>`).join("")}</div>` : "") +
      `<div class="panel"><div class="panel-head"><div class="panel-title">Erreichbarkeit und Zustand</div><div class="actions small"><span class="muted">7 Tage</span> <b class="${availCls(data.avail_7d)}">${fmtAvail(data.avail_7d)}</b> <span class="muted" style="margin-left:10px">30 Tage</span> <b class="${availCls(data.avail_30d)}">${fmtAvail(data.avail_30d)}</b></div></div>
        ${timelineBar(data.timeline, from, now)}
        <div class="tl-legend">${[["ok", "OK"], ["warn", "Warnung"], ["crit", "Kritisch"], ["offline", "Nicht erreichbar"], ["new", "Keine Daten"]].map(([k, l]) => `<span><i class="tl-${TL_COLORS[k]}"></i>${l}</span>`).join("")}</div></div>
      <div class="dash-cols">
        <div class="dash-col"><div class="panel flush"><div class="panel-head"><div class="panel-title">Geräte mit Problemen <span class="muted small">${bad.length}</span></div><button class="btn gray sm" type="button" data-alldev>Alle Geräte</button></div>
          <div class="rows">${bad.map((d) => `<div class="row"><span class="sdot ${{ crit: "error", warn: "warning" }[devState(d)]}"></span><div class="grow"><div class="title">${deviceLink(r.id, d.id, `<b>${esc(d.name)}</b>`)} <span class="muted small">${esc(TYPE_LABELS[d.type] || d.type)}</span></div>${d.message ? `<div class="body">${esc(d.message)}</div>` : ""}</div>${statePill(devState(d))}</div>`).join("") ||
            `<div class="row muted">${sum ? "Alle Geräte OK." : "Noch keine Daten."}</div>`}</div></div></div>
        <div class="dash-col"><div class="panel flush"><div class="panel-head"><div class="panel-title">Ereignisse</div><a class="btn gray sm" href="/events?instance=${enc(r.id)}" data-go>Alle</a></div>
          <div class="rows">${(data.events || []).slice(0, 10).map((e) => `<div class="row ev-item" title="${esc(e.body || "")}"><span class="sdot ${evDot(e.severity)}"></span><div class="grow"><div class="title">${esc(e.title)}</div><div class="t-sub">${esc(fmtTime(e.ts))}${e.body ? " · " + esc(e.body) : ""}</div></div></div>`).join("") || `<div class="row muted">Keine Ereignisse.</div>`}</div></div></div></div>`;
    qsa("[data-devstate]", pane).forEach((b) => b.onclick = () => { devFilter.state = b.dataset.devstate; setTab("devices"); });
    qs("[data-alldev]", pane).onclick = () => { devFilter.state = ""; setTab("devices"); };
  };

  const paneDevices = (pane, r, sum) => {
    if (!sum) { pane.innerHTML = empty("Noch keine Daten", "Die Geräte erscheinen mit der ersten Zusammenfassung.", "", "server"); return; }
    pane.innerHTML = `<div class="filters toolbar flex" style="margin:12px"><input type="search" data-dq placeholder="Gerät suchen …" aria-label="Gerät suchen" value="${esc(devFilter.q)}">
        <select data-dst aria-label="Zustand"><option value="">Alle Zustände</option>${DEV_STATES.map(([k, [l]]) => `<option value="${k}" ${devFilter.state === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <span class="muted small">Gerätename anklicken: Verlauf und alle Checks.</span></div><div data-dlist></div>`;
    const drawList = () => {
      const q = devFilter.q.trim().toLowerCase();
      const list = (sum.devices || []).filter((d) => (!devFilter.state || devState(d) === devFilter.state) && (!q || [d.name, d.host, d.group, d.message].some((x) => String(x || "").toLowerCase().includes(q))))
        .sort((a, b) => RANK[devState(b)] - RANK[devState(a)] || String(a.group).localeCompare(String(b.group), "de") || byName(a, b));
      qs("[data-dlist]", pane).innerHTML = !list.length ? empty("Keine Geräte", devFilter.q || devFilter.state ? "Filter ändern." : "", "", "server") :
        `<div class="panel flush"><div class="table-wrap"><table class="resp dev-table"><thead><tr><th>Zustand</th><th>Gerät</th><th>Typ</th><th>Ordner</th><th>Checks</th><th>Letzter Kontakt</th></tr></thead><tbody>
        ${list.map((d) => `<tr>
          <td data-l="Zustand">${statePill(devState(d))}</td>
          <td data-l="Gerät">${deviceLink(r.id, d.id, esc(d.name), "t-main")} <span class="muted small mono">${esc(d.host || "")}</span>${d.message ? `<div class="t-sub ${devState(d) === "crit" ? "cs-crit" : ""}">${esc(d.message)}</div>` : ""}</td>
          <td data-l="Typ" class="nowrap">${esc(TYPE_LABELS[d.type] || d.type)}</td>
          <td data-l="Ordner" class="small">${esc(d.group || "—")}</td>
          <td data-l="Checks" class="small">${checksSummary(d.checks)}</td>
          <td data-l="Letzter Kontakt" class="nowrap small" title="${esc(fmtTime(d.last_seen, true))}">${esc(fmtAgo(d.last_seen))}</td></tr>`).join("")}
        </tbody></table></div></div>`;
    };
    qs("[data-dq]", pane).oninput = (e) => { devFilter.q = e.target.value; drawList(); };
    qs("[data-dst]", pane).onchange = (e) => { devFilter.state = e.target.value; drawList(); };
    drawList();
  };

  const paneAlerts = (pane, r) => {
    const list = data.alerts || [];
    const active = list.filter((a) => !a.ended), ended = list.filter((a) => a.ended);
    pane.innerHTML = `<div class="panel flush"><div class="panel-head"><div class="panel-title">Aktive Alarme <span class="muted small">${active.length}</span></div>${monUrl(r.url) ? containerLink(r.url, "/alerts", `${icon("external")} Im Monitoring quittieren`, "btn gray sm") : ""}</div>
        <div class="rows">${active.map((a) => alertRow(a, false)).join("") || `<div class="row muted">Keine aktiven Alarme.</div>`}</div></div>
      <div class="panel flush"><div class="panel-head"><div class="panel-title">Verlauf</div><a class="btn gray sm" href="/alerts?tab=all&instance=${enc(r.id)}" data-go>Alle</a></div>${alertsTable(ended, false)}</div>`;
  };

  const paneConnection = (pane, inst, r, st) => {
    const push = inst.mode === "push";
    pane.innerHTML = `<div class="grid">
      <div class="panel"><div class="panel-head"><div class="panel-title">${push ? "Push vom Container" : "Abruf durch die Zentrale"}</div></div>
        ${push ? `<p class="panel-intro" style="padding:0">Im Container unter <i>Einstellungen → Schnittstellen → Zentrale</i> eintragen:</p>
          <div class="fl">URL der Zentrale</div>${codeBlock(data.push_url)}
          <table class="kv mt"><tr><td>Token</td><td><span class="mono">${esc(inst.token_prefix || "")}…</span> <span class="muted small">(wird nur beim Erzeugen angezeigt)</span></td></tr>
            <tr><td>Intervall</td><td>alle ${int(inst.interval)} Min. – im Container gleich einstellen</td></tr>
            <tr><td>Absender zuletzt</td><td class="mono">${esc(st.remote_ip || "—")}</td></tr></table>
          <div class="flex mt"><button class="btn gray" type="button" data-rotate data-adm>${icon("key")} Neuen Token erzeugen</button></div>`
        : `<table class="kv"><tr><td>Adresse</td><td class="mono">${esc(inst.url)}</td></tr>
            <tr><td>API-Token</td><td>${inst.has_api_token ? "hinterlegt" : '<span class="cs-crit">fehlt</span>'}</td></tr>
            <tr><td>Zertifikat</td><td>${inst.fingerprint ? `<span class="mono small" style="overflow-wrap:anywhere">${esc(inst.fingerprint)}</span>` : inst.insecure ? '<span class="cs-crit">jedes akzeptiert</span>' : "muss gültig sein (System-CAs)"}</td></tr>
            <tr><td>Intervall</td><td>alle ${int(inst.interval)} Min.</td></tr>
            <tr><td>Letzter Versuch</td><td>${esc(fmtAgo(st.last_try))}${st.error ? ` – <span class="cs-crit">${esc(st.error)}</span>` : ""}</td></tr></table>`}
      </div>
      <div class="panel"><div class="panel-head"><div class="panel-title">Kunde</div></div>
        <table class="kv">
          <tr><td>Name im Container</td><td>${esc(r.remote || "—")}</td></tr>
          <tr><td>PK95 Monitoring</td><td>${r.version ? "Version " + esc(r.version) : "—"}</td></tr>
          <tr><td>Weboberfläche</td><td>${r.url ? containerLink(r.url, "/", esc(r.url)) : "—"}</td></tr>
          <tr><td>Zusammenfassungen</td><td>${esc(fmtNum(st.summaries, 0))}</td></tr>
          <tr><td>Letzte Daten</td><td>${esc(fmtTime(st.last_seen, true))}</td></tr>
          <tr><td>Nicht erreichbar nach</td><td>${esc(fmtUptime(r.stale_after))} ohne Daten</td></tr>
          <tr><td>Angelegt</td><td>${esc(fmtTime(inst.created, true))}</td></tr>
          ${inst.notes ? `<tr><td>Notizen</td><td style="white-space:pre-wrap">${esc(inst.notes)}</td></tr>` : ""}
        </table>
        <div class="flex mt"><button class="btn red" type="button" data-del data-adm>${icon("trash")} Kunden löschen</button></div></div></div>`;
    bindCopy(pane);
    const rb = qs("[data-rotate]", pane);
    if (rb) rb.onclick = async () => {
      if (!(await confirmDialog({ title: "Neuen Push-Token erzeugen?", text: "Der bisherige Token gilt sofort nicht mehr. Bis der neue im Container eingetragen ist, kommen keine Daten an.", button: "Neuen Token erzeugen", tone: "", ic: "key" }))) return;
      run(rb, async () => { const t = await POST(`/api/instances/${enc(inst.id)}/token`); pushSetupDialog(inst, t.token, t.push_url); await load(); });
    };
    qs("[data-del]", pane).onclick = () => deleteInstance(r, () => go("/instances"));
  };

  const load = async () => {
    const r = await GET(`/api/instances/${enc(id)}`);
    if (token !== pageToken) return;
    data = r;
    setTitle(r.row.name);
    const focused = document.activeElement && document.activeElement.matches("[data-dq]");
    draw();
    if (focused) { const q = qs("[data-dq]", el); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
  };
  el.innerHTML = pageHead("Kunde", "Lade …", "", ["/instances", "Kunden"]);
  await load();
  every(30000, token, () => (document.querySelector("dialog[open]") || open.size || tab === "thresholds" ? null : load()));
};

// ---------- devices of all instances ----------
PAGES["/devices"] = async (el, token) => {
  const p = new URLSearchParams(location.search);
  const f = { q: p.get("q") || "", state: p.get("state") || "", inst: p.get("instance") || "", type: p.get("type") || "" };
  let rows = [];
  const draw = () => {
    const q = f.q.trim().toLowerCase();
    const insts = [...new Map(rows.map((d) => [d.instance_id, d.instance_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], "de"));
    const list = rows.filter((d) => {
      const s = devState(d);
      return (!f.state || (f.state === "bad" ? ["crit", "warn"].includes(s) : s === f.state)) && (!f.inst || d.instance_id === f.inst) && (!f.type || d.type === f.type)
        && (!q || [d.name, d.host, d.group, d.message, d.instance_name].some((x) => String(x || "").toLowerCase().includes(q)));
    }).sort((a, b) => RANK[devState(b)] - RANK[devState(a)] || a.instance_name.localeCompare(b.instance_name, "de") || byName(a, b));
    qs("[data-isel]", el).innerHTML = `<option value="">Alle Kunden</option>${insts.map(([id, n]) => `<option value="${esc(id)}" ${id === f.inst ? "selected" : ""}>${esc(n)}</option>`).join("")}`;
    const shown = list.slice(0, 500);
    qs("[data-list]", el).innerHTML = !list.length ? empty("Keine Geräte", rows.length ? "Filter ändern oder zurücksetzen." : "Geräte erscheinen, sobald die Container der Kunden ihre erste Zusammenfassung schicken.", "", "server") :
      `<div class="muted small" style="margin:0 12px 8px">${list.length} von ${rows.length} Geräten${list.length > 500 ? " – die ersten 500 angezeigt, Filter verfeinern" : ""}</div>
      <div class="panel flush"><div class="table-wrap"><table class="resp dev-table"><thead><tr><th>Zustand</th><th>Gerät</th><th>Kunde</th><th>Typ</th><th>Checks</th><th>Letzter Kontakt</th></tr></thead><tbody>
      ${shown.map((d) => `<tr>
        <td data-l="Zustand">${statePill(devState(d))}</td>
        <td data-l="Gerät">${deviceLink(d.instance_id, d.id, esc(d.name), "t-main")} <span class="muted small mono">${esc(d.host || "")}</span>${d.message ? `<div class="t-sub ${devState(d) === "crit" ? "cs-crit" : ""}">${esc(d.message)}</div>` : ""}</td>
        <td data-l="Kunde"><a href="${instHref(d.instance_id, "devices")}" data-go>${esc(d.instance_name)}</a>${["offline", "maintenance"].includes(d.instance_state) ? " " + iPill(d.instance_state, false) : ""}</td>
        <td data-l="Typ" class="nowrap">${esc(TYPE_LABELS[d.type] || d.type)}</td>
        <td data-l="Checks" class="small">${checksSummary(d.checks)}</td>
        <td data-l="Letzter Kontakt" class="nowrap small" title="${esc(fmtTime(d.last_seen, true))}">${esc(fmtAgo(d.last_seen))}</td></tr>`).join("")}
      </tbody></table></div></div>`;
    const qsp = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: f.q, state: f.state, instance: f.inst, type: f.type })) if (v) qsp.set(k, v);
    history.replaceState({}, "", "/devices" + (qsp.toString() ? "?" + qsp : ""));
  };
  const load = async () => {
    const d = await GET("/api/devices");
    if (token !== pageToken) return;
    rows = d.devices || [];
    draw();
  };
  el.innerHTML = pageHead("Geräte", "Alle Geräte aller Kunden aus der letzten Zusammenfassung ihrer Container." + " Der Gerätename öffnet Verlauf und Checks.") +
    `<div class="filters toolbar flex" style="margin:12px"><input type="search" data-q placeholder="Gerät, Host, Meldung …" aria-label="Suchen" value="${esc(f.q)}">
      <select data-ssel aria-label="Zustand"><option value="">Alle Zustände</option><option value="bad" ${f.state === "bad" ? "selected" : ""}>Mit Problemen</option>${DEV_STATES.map(([k, [l]]) => `<option value="${k}" ${f.state === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select data-isel aria-label="Kunde"></select>
      <select data-tsel aria-label="Typ"><option value="">Alle Typen</option>${Object.entries(TYPE_LABELS).map(([k, l]) => `<option value="${k}" ${f.type === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div data-list>${loadingPanel()}</div>`;
  qs("[data-q]", el).oninput = (e) => { f.q = e.target.value; draw(); };
  qs("[data-ssel]", el).onchange = (e) => { f.state = e.target.value; draw(); };
  qs("[data-isel]", el).onchange = (e) => { f.inst = e.target.value; draw(); };
  qs("[data-tsel]", el).onchange = (e) => { f.type = e.target.value; draw(); };
  await load();
  every(30000, token, load);
};

// ---------- alerts ----------
PAGES["/alerts"] = async (el, token) => {
  const p = new URLSearchParams(location.search);
  let tab = p.get("tab") === "all" ? "all" : "open";
  const inst = p.get("instance") || "";
  let hist = [];
  const draw = async (append) => {
    qsa("[data-atab]", el).forEach((b) => b.setAttribute("aria-selected", b.dataset.atab === tab));
    const box = qs("[data-list]", el);
    if (tab === "open") {
      const [r, ov] = await Promise.all([GET("/api/alerts"), loadOverview()]);
      if (token !== pageToken) return;
      const list = (r.alerts || []).filter((a) => !inst || a.instance_id === inst);
      const off = (ov.instances || []).filter((x) => x.state === "offline" && (!inst || x.id === inst));
      const groups = groupBy(list, (a) => a.instance_id);
      box.innerHTML = (off.length ? `<div class="panel flush"><div class="panel-head"><div class="panel-title">Nicht erreichbare Kunden <span class="muted small">${off.length}</span></div></div><div class="rows">
          ${off.map((x) => `<div class="row al-row"><span class="al-sev">${iPill("offline", false)}</span><div class="grow"><div class="title"><a href="${instHref(x.id)}" data-go><b>${esc(x.name)}</b></a></div><div class="body">${esc(x.error || "Keine Zusammenfassung mehr")}</div><div class="t-sub">letzte Daten ${esc(fmtAgo(x.last_seen))}</div></div></div>`).join("")}</div></div>` : "") +
        (list.length ? groups.map(([id, items]) => `<div class="panel flush"><div class="panel-head"><div class="panel-title"><a href="${instHref(id, "alerts")}" data-go>${esc(items[0].instance_name)}</a> <span class="muted small">${items.length}</span></div></div>
          <div class="rows">${items.sort((a, b) => (b.severity === "crit") - (a.severity === "crit") || b.started - a.started).map((a) => alertRow(a, false)).join("")}</div></div>`).join("")
          : off.length ? "" : empty("Keine aktiven Alarme", "Bei keinem Kunden ist gerade etwas offen.", "", "check"));
      return;
    }
    const before = append && hist.length ? hist[hist.length - 1].id : 0;
    const r = await GET(`/api/alerts?state=all&before=${before}${inst ? "&instance=" + enc(inst) : ""}`);
    if (token !== pageToken) return;
    hist = append ? hist.concat(r.alerts || []) : r.alerts || [];
    box.innerHTML = `<div class="panel flush">${alertsTable(hist)}</div>${r.more ? `<div style="text-align:center;margin:12px"><button class="btn gray" type="button" data-more>Ältere laden</button></div>` : ""}`;
    const m = qs("[data-more]", box);
    if (m) m.onclick = () => run(m, () => draw(true));
  };
  el.innerHTML = pageHead("Alarme", "Die Alarme aller Kunden, wie ihre Container sie melden. Quittiert wird im Monitoring des jeweiligen Kunden." + (inst ? ` <a href="/alerts" data-go>Filter aufheben</a>` : "")) +
    `<div class="tabs" role="tablist"><button type="button" role="tab" data-atab="open">${icon("bell")}Aktiv</button><button type="button" role="tab" data-atab="all">${icon("clock")}Verlauf</button></div><div data-list>${loadingPanel()}</div>`;
  qsa("[data-atab]", el).forEach((b) => b.onclick = () => { tab = b.dataset.atab; const q = new URLSearchParams(location.search); q.set("tab", tab); history.replaceState({}, "", "/alerts?" + q); qs("[data-list]", el).innerHTML = loadingPanel(); draw(false); });
  await draw(false);
  every(30000, token, () => (tab === "open" ? draw(false) : null));
};

// ---------- events ----------
PAGES["/events"] = async (el, token) => {
  const inst = new URLSearchParams(location.search).get("instance") || "";
  let sev = "", list = [];
  const load = async (append) => {
    const before = append && list.length ? list[list.length - 1].id : 0;
    const r = await GET(`/api/events?severity=${enc(sev)}&before=${enc(before)}${inst ? "&instance=" + enc(inst) : ""}`);
    if (token !== pageToken) return;
    list = append ? list.concat(r.events || []) : r.events || [];
    qs("[data-list]", el).innerHTML = list.length ? `<div class="panel flush"><div class="rows">${list.map(eventRow).join("")}</div></div>${r.more ? `<div style="text-align:center;margin:12px"><button class="btn gray" type="button" data-more>Ältere laden</button></div>` : ""}` : empty("Keine Ereignisse", "", "", "bell");
    const m = qs("[data-more]", el);
    if (m) m.onclick = () => run(m, () => load(true));
  };
  el.innerHTML = pageHead("Ereignisse", "Was die Zentrale beobachtet hat: Kunden nicht erreichbar und wieder da, Zustandswechsel, neue und beendete Alarme der Kunden, Änderungen." + (inst ? ` <a href="/events" data-go>Filter aufheben</a>` : ""),
    `<select data-sev aria-label="Schweregrad" style="width:auto"><option value="">Alle Stufen</option><option value="warning">ab Warnung</option><option value="critical">nur Kritisch</option></select>`) + `<div data-list>${loadingPanel()}</div>`;
  qs("[data-sev]", el).onchange = (e) => { sev = e.target.value; load(false); };
  await load(false);
  every(30000, token, () => (list.length <= 50 ? load(false) : null));
};

// ---------- settings ----------
function formSubmit(form, fn, prefix) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = qs('button[type="submit"]', form);
    if (btn) btn.disabled = true;
    try { showErrors(form, null); await fn(formValues(form)); }
    catch (err) { showErrors(form, prefix ? stripErr(err, prefix) : err); }
    finally { if (btn) btn.disabled = false; }
  };
}

function heartbeatState(h) {
  const s = h.status || {};
  if (!h.enabled) return "";
  if (s.error) return callout("yellow", "Das letzte Lebenszeichen kam nicht an", esc(s.error));
  return `<p class="muted small" style="margin:0">${s.last_ok ? `Zuletzt angekommen: ${esc(fmtTime(s.last_ok))}` : "Noch keines gesendet, seit der Server läuft."}</p>`;
}

// ---------- backups of the server (settings → Sicherung) ----------
const BKINDS = { auto: ["Täglich", ""], manual: ["Von Hand", "blue"], restore: ["Vor Wiederherstellung", "amber"] };

// uploadForm sends a form with a file; the fields go first, the server checks them before it
// reads the file.
async function uploadForm(path, fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append("file", file);
  let res;
  try { res = await fetch(path, { method: "POST", headers: { "X-PK95": "1" }, credentials: "same-origin", body: fd }); }
  catch (e) { throw Object.assign(new Error("Die Verbindung zum Server ist abgebrochen. Steht ein Reverse Proxy davor, lässt er so große Dateien vielleicht nicht durch."), { network: true }); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 413 && !data.error) throw new Error("Der Reverse Proxy vor dem Server lässt so große Dateien nicht durch.");
  if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { fields: data.fields || null, status: res.status });
  return data;
}

// restoring waits for the restart with the restored backup and opens the login page.
function restoring() {
  qsa("dialog[open]").forEach((d) => d.close());
  state.user = null; pageToken++;
  app.innerHTML = sheet("Wiederherstellung", `<p class="muted" style="font-size:14px"><span class="spinner"></span> Der Server startet mit der Sicherung neu. Danach meldest du dich mit dem Konto und Passwort aus der Sicherung an.</p>
    <p class="hint" data-late hidden>Das dauert länger als üblich. Hat sich mit der Sicherung das Zertifikat geändert, muss der Browser ihm erst wieder vertrauen: <a href="/">Seite neu laden</a>.</p>`);
  const ic = qs("[data-theme-icon]"); if (ic) ic.onclick = setTheme;
  const began = Date.now();
  const tick = async () => {
    try { await GET("/api/session"); location.href = "/"; return; } catch (e) { /* restarting */ }
    if (Date.now() - began > 20000) qs("[data-late]").hidden = false;
    setTimeout(tick, 1500);
  };
  setTimeout(tick, 2500);
}

// restoreCall sends a restore and waits for the restart. After 502 and 504 the server goes on:
// only the proxy in front of it gave up waiting.
async function restoreCall(fn) {
  try { await fn(); } catch (e) { if (e.status !== 502 && e.status !== 504) throw e; }
  restoring();
  return false;
}

async function backupPanel(box, alive) {
  let info = await GET("/api/serverbackup"), timer = 0;
  const pw = { name: "password", label: "Dein Passwort", type: "password", autocomplete: "current-password", hint: "Das Passwort, mit dem du dich anmeldest." };
  const cert = { name: "cert", label: "Zertifikat aus der Sicherung übernehmen", type: "checkbox", value: true, wide: true, hint: "Container und Fernseher vertrauen vielleicht diesem Zertifikat. Nur abwählen, wenn du seitdem ein neueres eigenes Zertifikat hinterlegt hast." };
  const warn = "Alle Daten und Einstellungen werden durch den Stand der Sicherung ersetzt, auch Benutzer und Passwörter. Der jetzige Stand wird vorher gesichert. Der Server startet neu, alle Anmeldungen enden.";
  const draw = () => {
    const i = info, files = i.files || [], sum = files.reduce((a, f) => a + f.size, 0);
    box.innerHTML = `<div class="panel"><div class="panel-head"><div class="panel-title">Sicherung</div></div>
      <p class="hint" style="margin:0 0 12px">Eine Sicherung enthält die ganze Datenbank (Kunden mit ihren Zugangsdaten, Schwellwerte, Dashboards, Einstellungen, Verlauf, Benutzer) und das Zertifikat. Die Messwerte der Geräte sind nicht dabei.</p>
      <table class="kv">
        <tr><td>Täglich</td><td>${i.enabled ? `${pill("ein", "green", true)} <span class="muted small">nächstes Mal ${esc(fmtTime(i.next, true))}, die letzten ${esc(i.keep)} bleiben</span>` : pill("aus", "amber")}</td></tr>
        <tr><td>Letzte Sicherung</td><td>${i.last ? esc(fmtTime(i.last, true)) : '<span class="muted">noch keine</span>'}</td></tr>
        <tr><td>Belegter Platz</td><td>${esc(fmtBytes(sum))}</td></tr>
      </table>
      ${i.error ? callout("red", "Die letzte tägliche Sicherung ist fehlgeschlagen", esc(i.error)) : ""}
      <div class="flex mt">
        <button class="btn" type="button" data-bk-now ${i.running ? "disabled" : ""}>${i.running ? '<span class="spinner"></span> Läuft …' : `${icon("archive")} Jetzt sichern`}</button>
        <button class="btn gray" type="button" data-bk-plan>${icon("clock")} Zeitplan ändern</button>
        <button class="btn gray" type="button" data-bk-upload>${icon("refresh")} Aus Datei wiederherstellen</button>
      </div></div>
      <div class="panel mt"><div class="panel-head"><div class="panel-title">Vorhandene Sicherungen</div></div>
      ${files.length ? `<div class="table-wrap"><table class="resp"><thead><tr><th>Zeitpunkt</th><th>Art</th><th>Größe</th><th></th></tr></thead><tbody>
        ${files.map((f) => { const when = fmtTime(f.created, true); return `<tr><td data-l="Zeitpunkt" class="t-main nowrap">${esc(when)}</td><td data-l="Art">${pill(...(BKINDS[f.kind] || [f.kind]))}</td><td data-l="Größe" class="nowrap">${esc(fmtBytes(f.size))}</td>
          <td class="act"><button class="ib" type="button" title="Herunterladen" aria-label="Sicherung vom ${esc(when)} herunterladen" data-bk-get="${esc(f.name)}">${icon("download")}</button><button class="ib" type="button" title="Wiederherstellen" aria-label="Sicherung vom ${esc(when)} wiederherstellen" data-bk-restore="${esc(f.name)}">${icon("refresh")}</button><button class="ib red" type="button" title="Löschen" aria-label="Sicherung vom ${esc(when)} löschen" data-bk-del="${esc(f.name)}">${icon("trash")}</button></td></tr>`; }).join("")}
        </tbody></table></div>` : '<p class="muted small">Noch keine Sicherung.</p>'}
      ${callout("", "Sicherungen auch woanders aufbewahren", "Diese Dateien liegen im Ordner <code>backups</code> des Datenordners, also auf demselben Server. Fällt er aus, sind auch sie weg. Lade deshalb regelmäßig eine herunter, oder nimm den Ordner in die Sicherung des Docker-Hosts auf.")}
      </div>`;
    clearTimeout(timer);
    if (i.running) timer = setTimeout(async () => { if (alive()) { info = await GET("/api/serverbackup").catch(() => info); if (alive()) draw(); } }, 3000);
    const file = (b, k) => files.find((f) => f.name === b.dataset[k]);
    qs("[data-bk-now]", box).onclick = (e) => run(e.currentTarget, async () => { info = await POST("/api/serverbackup/run"); setTimeout(draw); }, "Gesichert.");
    qs("[data-bk-plan]", box).onclick = () => formDialog({
      title: "Tägliche Sicherung", ic: "clock",
      fields: [
        { name: "enabled", label: "Jeden Tag sichern", type: "checkbox", value: i.enabled, wide: true },
        { name: "time", label: "Uhrzeit", type: "time", value: i.time, hint: "War der Server zu der Zeit aus, holt er die Sicherung nach." },
        { name: "keep", label: "Aufbewahren (Anzahl)", type: "number", min: 1, max: 90, value: i.keep, hint: "Ältere tägliche Sicherungen werden gelöscht. Von Hand erstellte bleiben." },
      ],
      submit: async (v) => { info = await PUT("/api/serverbackup", v); toast("Gespeichert."); draw(); },
    });
    qs("[data-bk-upload]", box).onclick = () => formDialog({
      title: "Aus Datei wiederherstellen", ic: "refresh", tone: "red", button: "Wiederherstellen", text: warn,
      fields: [
        { name: "file", label: "Sicherungsdatei", type: "file", wide: true },
        { name: "file_password", label: "Passwort der Datei", type: "password", autocomplete: "off", hint: "Beim Herunterladen vergeben. Leer lassen, wenn die Datei direkt aus dem Ordner backups stammt." },
        pw, cert,
      ],
      submit: (v, dl) => restoreCall(() => uploadForm("/api/serverbackup/restore", { password: v.password, file_password: v.file_password, cert: v.cert ? "1" : "" }, qs('[name="file"]', dl).files[0])),
    });
    qsa("[data-bk-restore]", box).forEach((b) => b.onclick = () => formDialog({
      title: `Sicherung vom ${fmtTime(file(b, "bkRestore").created, true)} wiederherstellen?`, ic: "refresh", tone: "red", button: "Wiederherstellen", text: warn,
      fields: [pw, cert],
      submit: (v) => restoreCall(() => POST(`/api/serverbackup/files/${enc(b.dataset.bkRestore)}/restore`, v)),
    }));
    qsa("[data-bk-get]", box).forEach((b) => b.onclick = () => formDialog({
      title: "Sicherung herunterladen", ic: "download", button: "Herunterladen",
      text: "Die Sicherung enthält alle Zugangsdaten der Zentrale und wird deshalb verschlüsselt. Ohne das Passwort der Datei lässt sie sich nicht wiederherstellen, also gut aufbewahren.",
      fields: [
        { name: "file_password", label: "Neues Passwort für die Datei", type: "password", autocomplete: "new-password", hint: "Mindestens 10 Zeichen." },
        { name: "repeat", label: "Passwort wiederholen", type: "password", autocomplete: "new-password" },
        pw,
      ],
      submit: async (v) => {
        if (v.file_password !== v.repeat) throw Object.assign(new Error("Die Passwörter stimmen nicht überein."), { fields: { repeat: "Stimmt nicht überein." } });
        await downloadBackup(b.dataset.bkGet, v);
      },
    }));
    qsa("[data-bk-del]", box).forEach((b) => b.onclick = async () => {
      if (await confirmDialog({ title: `Sicherung vom ${fmtTime(file(b, "bkDel").created, true)} löschen?`, text: "Sie lässt sich danach nicht mehr wiederherstellen." }))
        run(b, async () => { info = await DEL(`/api/serverbackup/files/${enc(b.dataset.bkDel)}`); draw(); }, "Sicherung gelöscht.");
    });
  };
  draw();
}

async function downloadBackup(name, v) {
  let res;
  try {
    res = await fetch(`/api/serverbackup/files/${enc(name)}/download`, { method: "POST", headers: { "X-PK95": "1", "Content-Type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ password: v.password, file_password: v.file_password }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw Object.assign(new Error(d.error || `Fehler ${res.status}`), { fields: d.fields || null, status: res.status }); }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url; a.download = name.replace(/\.tar\.gz$/, "") + ".pk95backup";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { if (e.status) throw e; throw new Error("Der Download ist abgebrochen."); }
}

// accountPane is the own account (all roles): passkeys, two-factor sign-in and password.
function accountPane(pks) {
  const pkProblem = passkeyProblem();
  return `
      <div class="panel"><div class="panel-head"><div class="panel-title">Konto</div></div>
        <table class="kv"><tr><td>Angemeldet als</td><td><b>${esc(state.user)}</b></td></tr></table></div>
      <div class="panel flush"><div class="panel-head"><div class="panel-title">Passkeys</div>${pkProblem ? "" : `<div class="actions"><button class="btn" type="button" data-pk-add>${icon("plus")} Passkey hinzufügen</button></div>`}</div>
        <p class="panel-intro">Ohne Benutzername und Passwort anmelden: mit Fingerabdruck, Gesicht, Geräte-PIN oder Sicherheitsschlüssel. Das Passwort funktioniert weiterhin.</p>
        ${pkProblem ? `<div class="pk-note">${callout("yellow", "Hier nicht möglich", esc(pkProblem))}</div>`
      : pks.self_signed ? `<div class="pk-note">${callout("yellow", "Selbst signiertes Zertifikat", "Browser lassen Passkeys nur zu, wenn sie dem Zertifikat der Seite vertrauen. Eine bestätigte Zertifikatswarnung reicht nicht: Es braucht ein gültiges Zertifikat, z. B. über einen Reverse Proxy.")}</div>` : ""}
        <div data-passkeys></div></div>
      <div class="panel" data-totp><div class="panel-head"><div class="panel-title">Zwei-Faktor-Anmeldung</div></div><div class="flex"><span class="spinner"></span> Lade …</div></div>
      <div class="panel"><div class="panel-head"><div class="panel-title">Passwort ändern</div></div>
        <form class="form" data-pw novalidate><div class="form-error" hidden></div><div class="form-grid">
          ${field({ name: "old", label: "Aktuelles Passwort", type: "password", autocomplete: "current-password" })}
          ${field({ name: "new", label: "Neues Passwort", type: "password", hint: "Mindestens 10 Zeichen. Andere Sitzungen werden abgemeldet, Passkeys bleiben gültig.", autocomplete: "new-password" })}
        </div><div><button class="btn" type="submit">Passwort ändern</button></div></form></div>`;
}
function bindAccount(el, pks) {
  const drawPasskeys = (list) => {
    qs("[data-passkeys]", el).innerHTML = list.length ? `<div class="table-wrap"><table class="resp"><thead><tr><th>Name</th><th>Gilt für</th><th>Erstellt</th><th>Zuletzt benutzt</th><th></th></tr></thead><tbody>
      ${list.map((p) => `<tr><td data-l="Name" class="t-main">${esc(p.name)}</td><td data-l="Gilt für" class="mono small">${esc(p.rp_id)}</td>
        <td data-l="Erstellt" class="small nowrap">${esc(fmtTime(p.created, true))}</td><td data-l="Zuletzt benutzt" class="small nowrap">${p.last_used ? esc(fmtAgo(p.last_used)) : '<span class="muted">nie</span>'}</td>
        <td class="act"><button class="ib red" type="button" title="Entfernen" aria-label="Passkey ${esc(p.name)} entfernen" data-pk-del="${esc(p.id)}">${icon("trash")}</button></td></tr>`).join("")}
      </tbody></table></div>` : `<div style="padding:0 16px 16px" class="muted small">Noch kein Passkey.</div>`;
    qsa("[data-pk-del]", el).forEach((b) => b.onclick = async () => {
      const p = list.find((x) => String(x.id) === b.dataset.pkDel);
      if (await confirmDialog({ title: `Passkey „${p ? p.name : ""}“ entfernen?`, text: "Anmelden ist damit nicht mehr möglich, und andere Sitzungen, die damit gestartet wurden, enden. Auf dem Gerät oder im Passwortmanager löschst du ihn bei Bedarf selbst.", button: "Entfernen" }))
        run(b, async () => { await DEL(`/api/passkeys/${enc(b.dataset.pkDel)}`); drawPasskeys((await GET("/api/passkeys")).passkeys || []); }, "Passkey entfernt.");
    });
  };
  drawPasskeys(pks.passkeys || []);
  const pkAdd = qs("[data-pk-add]", el);
  if (pkAdd) pkAdd.onclick = () => formDialog({
    title: "Passkey hinzufügen", ic: "key", button: "Weiter", cls: "",
    text: `Danach fragt der Browser, wo der Passkey gespeichert werden soll. Er gilt für <b>${esc(location.hostname)}</b>.`,
    fields: [{ name: "name", label: "Name", required: true, value: deviceName(), placeholder: "z. B. Laptop", hint: "Damit du ihn in der Liste wiedererkennst.", wide: true },
      { name: "password", label: "Aktuelles Passwort", type: "password", required: true, autocomplete: "current-password", wide: true }],
    submit: async (v) => {
      const b = await POST("/api/passkeys/begin", { name: v.name.trim(), password: v.password });
      await POST("/api/passkeys", { id: b.id, credential: await passkeyCreate(b.options) });
      drawPasskeys((await GET("/api/passkeys")).passkeys || []);
      toast("Passkey eingerichtet.");
    },
  });
  const pf = qs("[data-pw]", el);
  formSubmit(pf, async (v) => { await POST("/api/account/password", { old: v.old, new: v.new }); pf.reset(); toast("Passwort geändert. Andere Sitzungen wurden abgemeldet."); });
  bindTOTP(qs("[data-totp]", el));
}

// bindTOTP fills the panel of the two-factor sign-in (TOTP): set up, new recovery codes, off.
async function bindTOTP(box) {
  const pwField = { name: "password", label: "Aktuelles Passwort", type: "password", required: true, autocomplete: "current-password", wide: true };
  const draw = (t) => {
    box.innerHTML = `<div class="panel-head"><div class="panel-title">Zwei-Faktor-Anmeldung</div><div class="actions">${t.enabled
      ? `<button class="btn gray" type="button" data-totp-codes>${icon("refresh")} Neue Wiederherstellungscodes</button><button class="btn gray" type="button" data-totp-off>Abschalten</button>`
      : `<button class="btn" type="button" data-totp-on>${icon("shield")} Einrichten</button>`}</div></div>
      <p class="hint" style="margin:0 0 12px">Nach dem Passwort zusätzlich ein Code aus einer Authenticator-App, z. B. Microsoft Authenticator, Google Authenticator oder einem Passwortmanager. Die Anmeldung mit Passkey braucht keinen Code.</p>
      <table class="kv"><tr><td>Status</td><td>${t.enabled ? pill("eingerichtet", "green") : pill("aus")}</td></tr>
        ${t.enabled ? `<tr><td>Wiederherstellungscodes</td><td>${int(t.recovery_left)} übrig${t.recovery_left <= 3 ? ` – ${pill("bitte neue erzeugen", "amber")}` : ""}</td></tr>` : ""}</table>`;
    const on = (sel, fn) => { const b = qs(sel, box); if (b) b.onclick = fn; };
    on("[data-totp-on]", () => formDialog({
      title: "Zwei-Faktor-Anmeldung einrichten", ic: "shield", button: "Weiter", cls: "", fields: [pwField],
      submit: async (v) => { const b = await POST("/api/account/totp/begin", { password: v.password }); setTimeout(() => confirm(b), 0); },
    }));
    on("[data-totp-codes]", () => formDialog({
      title: "Neue Wiederherstellungscodes", ic: "refresh", button: "Erzeugen", cls: "", fields: [pwField],
      text: "Die bisherigen Codes gelten danach nicht mehr.",
      submit: async (v) => { const r = await POST("/api/account/totp/recovery", { password: v.password }); setTimeout(() => showCodes(r.codes), 0); },
    }));
    on("[data-totp-off]", () => formDialog({
      title: "Zwei-Faktor-Anmeldung abschalten?", ic: "shield", tone: "red", button: "Abschalten", cls: "", fields: [pwField],
      text: "Danach reicht wieder das Passwort. Die Wiederherstellungscodes verfallen.",
      submit: async (v) => { draw(await POST("/api/account/totp/disable", { password: v.password })); toast("Zwei-Faktor-Anmeldung abgeschaltet."); },
    }));
  };
  // confirm shows the QR code; a code from the app turns it on.
  const confirm = (b) => formDialog({
    title: "Mit der App verbinden", ic: "shield", button: "Einschalten", cls: "",
    text: "Scanne den QR-Code mit deiner Authenticator-App und gib dann den Code ein, den sie anzeigt.",
    fields: [{ type: "html", name: "qr", wide: true, html: `<img class="totp-qr" src="${esc(b.qr)}" alt="QR-Code für die Authenticator-App">
        <details class="howto"><summary>Kein QR-Code möglich? Schlüssel von Hand eingeben</summary>
          <div class="code"><pre>${esc(b.secret.match(/.{1,4}/g).join(" "))}</pre><button class="ib" type="button" title="Kopieren" aria-label="Schlüssel kopieren" data-copy="${esc(b.secret)}">${icon("copy")}</button></div>
          <p class="hint">Zeitbasiert (TOTP), 6 Stellen, 30 Sekunden.</p></details>` },
      { name: "code", label: "Code aus der App", required: true, mono: true, autocomplete: "one-time-code", placeholder: "123456", wide: true }],
    onMount: (d) => { bindCopy(d); qs('[name="code"]', d).focus(); },
    submit: async (v) => { const r = await POST("/api/account/totp", { id: b.id, code: v.code }); setTimeout(() => showCodes(r.codes), 0); },
  });
  // showCodes shows the recovery codes – only this once.
  const showCodes = (codes) => {
    const text = codes.join("\n");
    const d = openDialog(`<div class="dlg-head"><span class="dlg-ic">${icon("key")}</span><div class="grow"><div class="dlg-title">Wiederherstellungscodes</div>
        <p class="dlg-text">Jeder Code ersetzt einmal den Code aus der App, falls das Telefon fehlt. Bewahre sie sicher auf, z. B. im Passwortmanager – sie werden nur dieses eine Mal angezeigt.</p></div></div>
      <div class="dlg-body"><div class="code totp-codes"><pre>${esc(text)}</pre><button class="ib" type="button" title="Kopieren" aria-label="Codes kopieren" data-copy="${esc(text)}">${icon("copy")}</button></div></div>
      <div class="dlg-foot"><span class="spacer"></span><button class="btn" type="button" data-close>Fertig</button></div>`);
    bindCopy(d);
    qs("[data-close]", d).onclick = () => d.close();
    d.addEventListener("close", async () => { try { draw(await GET("/api/account/totp")); } catch (e) { toastErr(e); } });
    qs("[data-copy]", d).focus();
  };
  try { draw(await GET("/api/account/totp")); } catch (e) { box.innerHTML = `<div class="panel-head"><div class="panel-title">Zwei-Faktor-Anmeldung</div></div>${callout("rose", "Nicht geladen", esc(e.message))}`; }
}

// usersPanel: accounts and their roles (administrators only).
async function usersPanel(box) {
  if (state.pub) { box.innerHTML = `<div class="panel">${empty("In der Demo nicht zu sehen", "Hier legst du Benutzer an und vergibst Rollen.", "", "users")}</div>`; return; }
  const draw = (users) => {
    box.innerHTML = `<div class="panel flush"><div class="panel-head"><div class="panel-title">Benutzer</div><div class="actions"><button class="btn" type="button" data-u-add>${icon("plus")} Benutzer anlegen</button></div></div>
      <p class="panel-intro">Wer sich hier anmeldet und was er darf. Änderungen stehen unter „Ereignisse“.</p>
      <div class="table-wrap"><table class="resp"><thead><tr><th>Benutzer</th><th>Rolle</th><th>Passkeys</th><th>2FA</th><th>Zuletzt angemeldet</th><th><span class="sr-only">Aktionen</span></th></tr></thead><tbody>
      ${users.map((u) => {
    const ib = (act, ic, l, red) => `<button class="ib${red ? " red" : ""}" type="button" data-u-${act}="${esc(u.id)}" title="${l}" aria-label="${esc(`${u.username}: ${l}`)}">${icon(ic)}</button>`;
    return `<tr><td data-l="Benutzer"><div class="t-main">${esc(u.username)} ${u.me ? pill("du", "blue") : ""}</div><div class="t-sub">angelegt ${esc(fmtTime(u.created, true))}</div></td>
        <td data-l="Rolle">${esc(ROLE_NAMES[u.role] || u.role)}</td>
        <td data-l="Passkeys">${u.passkeys ? int(u.passkeys) : '<span class="muted">keine</span>'}</td>
        <td data-l="2FA">${u.totp ? pill("an", "green") : '<span class="muted">aus</span>'}</td>
        <td data-l="Zuletzt angemeldet" class="small nowrap">${u.last_login ? `<span title="${esc(fmtTime(u.last_login, true))}">${esc(fmtAgo(u.last_login))}</span>` : '<span class="muted">—</span>'}</td>
        <td class="actions-cell">${u.me ? `<span class="muted small">siehe „Konto“</span>` : `<div class="flex nowrap">${ib("role", "pencil", "Rolle ändern")}${ib("pw", "key", "Neues Passwort")}${u.passkeys ? ib("pk", "lock", "Passkeys entfernen") : ""}${u.totp ? ib("totp", "shield", "Zwei-Faktor-Anmeldung zurücksetzen") : ""}${ib("del", "trash", "Löschen", true)}</div>`}</td></tr>`;
  }).join("")}
      </tbody></table></div></div>
      <div class="panel"><div class="panel-head"><div class="panel-title">Was die Rollen dürfen</div></div>
        <table class="kv">${Object.keys(ROLE_HELP).map((k) => `<tr><td>${esc(ROLE_NAMES[k])}</td><td>${esc(ROLE_HELP[k])}</td></tr>`).join("")}</table></div>`;
    const on = (act, fn) => qsa(`[data-u-${act}]`, box).forEach((b) => b.onclick = () => fn(users.find((u) => String(u.id) === b.getAttribute(`data-u-${act}`)), b));
    const ends = "Das Konto wird überall abgemeldet.";
    qs("[data-u-add]", box).onclick = () => formDialog({
      title: "Benutzer anlegen", ic: "user", button: "Anlegen", cls: "",
      fields: [{ name: "username", label: "Benutzername", required: true, wide: true, autocomplete: "off", placeholder: "z. B. m.muster" },
        { name: "password", label: "Erstes Passwort", type: "password", required: true, wide: true, autocomplete: "new-password", hint: "Mindestens 10 Zeichen. Der Benutzer ändert es unter „Mein Konto“." },
        { name: "role", label: "Rolle", type: "radio", value: "viewer", wide: true, options: roleOptions() }],
      submit: async (v) => { draw((await POST("/api/users", v)).users); toast("Benutzer angelegt."); },
    });
    on("role", (u) => formDialog({
      title: `Rolle von ${u.username}`, ic: "user", cls: "", text: ends,
      fields: [{ name: "role", label: "Rolle", type: "radio", value: u.role, wide: true, options: roleOptions() }],
      submit: async (v) => { draw((await PUT(`/api/users/${enc(u.id)}`, v)).users); toast("Gespeichert."); },
    }));
    on("pw", (u) => formDialog({
      title: `Neues Passwort für ${u.username}`, ic: "key", cls: "", button: "Setzen", text: ends + (u.passkeys ? " Die Passkeys gelten weiter." : ""),
      fields: [{ name: "password", label: "Neues Passwort", type: "password", required: true, wide: true, autocomplete: "new-password", hint: "Mindestens 10 Zeichen." }],
      submit: async (v) => { draw((await POST(`/api/users/${enc(u.id)}/password`, v)).users); toast("Passwort gesetzt."); },
    }));
    on("pk", async (u, b) => {
      if (await confirmDialog({ title: `Passkeys von ${u.username} entfernen?`, text: `Anmelden geht dann nur noch mit dem Passwort. ${ends}`, button: "Entfernen" }))
        run(b, async () => draw((await DEL(`/api/users/${enc(u.id)}/passkeys`)).users), "Passkeys entfernt.");
    });
    on("totp", async (u, b) => {
      if (await confirmDialog({ title: `Zwei-Faktor-Anmeldung von ${u.username} zurücksetzen?`, text: `Zum Beispiel, wenn das Telefon verloren ist: Danach reicht das Passwort, und ${esc(u.username)} kann sie unter „Konto“ neu einrichten. ${ends}`, button: "Zurücksetzen", ic: "shield" }))
        run(b, async () => draw((await DEL(`/api/users/${enc(u.id)}/totp`)).users), "Zwei-Faktor-Anmeldung zurückgesetzt.");
    });
    on("del", async (u, b) => {
      if (await confirmDialog({ title: `${u.username} löschen?`, text: "Das Konto wird überall abgemeldet und entfernt." }))
        run(b, async () => draw((await DEL(`/api/users/${enc(u.id)}`)).users), "Benutzer gelöscht.");
    });
  };
  draw((await GET("/api/users")).users);
}

const STABS = [["general", "Allgemein", "cog"], ["notify", "Benachrichtigungen", "bell"], ["backup", "Sicherung", "archive"], ["users", "Benutzer", "users"], ["account", "Konto", "user"]];

PAGES["/settings"] = async (el, token) => {
  if (!can("admin")) { // the own account is all there is
    const pks = await GET("/api/passkeys");
    if (token !== pageToken) return;
    el.innerHTML = pageHead("Mein Konto", `Rolle: ${esc(ROLE_NAMES[state.role] || state.role)}`) + `<div class="set-pane">${accountPane(pks)}</div>`;
    bindAccount(el, pks);
    return;
  }
  const [sys, set, pks] = await Promise.all([GET("/api/system"), GET("/api/settings"), GET("/api/passkeys")]);
  if (token !== pageToken) return;
  const g = set.general || {}, n = set.notify || {}, al = set.alerts || {}, envv = set.env || {}, sess = set.sessions || {}, hbt = set.heartbeat || {};
  const times = (list, cur, unit) => [[0, "Nie"], ...[...new Set([...list, cur])].filter(Boolean).sort((a, b) => a - b).map((v) => [v, sessionTime(v * unit)])];
  const has = (k) => !!n["has_" + k];
  el.innerHTML = pageHead("Einstellungen", "Für die Zentrale. Einen Kunden stellst du auf seiner Seite ein.") +
    `<div class="tabs set-tabs" role="tablist" aria-label="Bereiche">${STABS.map(([k, l, ic]) => `<button type="button" role="tab" data-stab="${k}" aria-selected="false" tabindex="-1">${icon(ic)}${l}</button>`).join("")}</div>
    <div class="set-pane" data-spane="general" hidden><div class="grid set-grid">
      <div class="panel"><div class="panel-head"><div class="panel-title">Allgemein</div></div>
        <form class="form" data-general novalidate><div class="form-error" hidden></div>
          <div class="form-grid">
          ${field({ name: "name", label: "Name der Zentrale", value: envv.name || g.name, placeholder: "z. B. PK95 IT-Service", hint: envv.name ? "Durch PK95ZEN_NAME festgelegt." : "Steht oben in der Leiste und in Benachrichtigungen." })}
          ${field({ name: "public_url", label: "Adresse der Zentrale", value: envv.public_url || g.public_url, mono: true, placeholder: location.origin, hint: envv.public_url ? "Durch PK95ZEN_PUBLIC_URL festgelegt." : "Unter dieser Adresse erreichen die Container die Zentrale (Push-URL). Leer = Adresse aus dem Browser." })}
          ${field({ name: "retention_days", label: "Verlauf aufbewahren (Tage)", type: "number", min: 7, max: 3650, value: g.retention_days, hint: "Zustandsverlauf, beendete Alarme und Ereignisse." })}
          </div><div><button class="btn" type="submit">Speichern</button></div></form></div>
      <div class="panel"><div class="panel-head"><div class="panel-title">System</div></div>
        <table class="kv">
          <tr><td>Version</td><td>PK95 Zentrale ${esc(sys.version)} ${sys.demo ? pill("Demo", "amber") : ""}</td></tr>
          <tr><td>Push-URL für die Container</td><td class="mono small" style="overflow-wrap:anywhere">${esc(sys.push_url)}</td></tr>
          ${sys.fingerprint ? `<tr><td>Zertifikat</td><td>${sys.trusted ? pill("vertrauenswürdig", "green") : pill("selbst signiert", "amber")}<div class="mono small" style="overflow-wrap:anywhere;margin-top:4px">${esc(sys.fingerprint)}</div></td></tr>` : ""}
          <tr><td>Läuft seit</td><td>${sys.started ? `${esc(fmtTime(sys.started, true))} <span class="muted">(${esc(fmtUptime(nowSec() - sys.started))})</span>` : "—"}</td></tr>
          <tr><td>Kunden</td><td>${esc(fmtNum(sys.instances, 0))}</td></tr>
          <tr><td>Geräte</td><td>${esc(fmtNum(sys.devices, 0))}</td></tr>
          <tr><td>Datenbank</td><td>${esc(fmtBytes(sys.db_size))}</td></tr>
          <tr><td>Datenverzeichnis</td><td class="mono">${esc(sys.data_dir || "—")}</td></tr>
        </table>
        ${sys.fingerprint && !sys.trusted ? `<p class="muted small mt">Die Container prüfen beim Push das Zertifikat der Zentrale. Mit dem selbst signierten Zertifikat schlägt das fehl – die Zentrale daher hinter einen Reverse Proxy mit gültigem Zertifikat stellen (siehe README) oder ein eigenes Zertifikat als cert.pem/key.pem ins Datenverzeichnis legen.</p>` : ""}</div>
      <div class="panel"><div class="panel-head"><div class="panel-title">Abmeldung</div></div>
        <p class="panel-intro">Wann eine Anmeldung von selbst endet. Zwei Minuten vorher fragt die Oberfläche nach.</p>
        <form class="form" data-sessions novalidate><div class="form-error" hidden></div><div class="form-grid">
          ${field({ name: "idle_minutes", label: "Ohne Benutzung abmelden nach", type: "select", value: sess.idle_minutes, options: times([15, 30, 60, 120, 240, 480], sess.idle_minutes, 1), hint: "Dass sich eine Seite selbst aktualisiert, zählt nicht als Benutzung." })}
          ${field({ name: "max_hours", label: "Höchstens angemeldet", type: "select", value: sess.max_hours, options: times([8, 12, 24, 72, 168], sess.max_hours, 60), hint: "Danach ist eine neue Anmeldung nötig, auch bei Benutzung. Für eine dauerhafte Anzeige beides auf „Nie“ stellen." })}
        </div><div><button class="btn" type="submit">Speichern</button></div></form></div>
    </div></div>
    <div class="set-pane" data-spane="notify" hidden>
      <div class="panel"><div class="panel-head"><div class="panel-title">Was die Zentrale meldet</div></div>
        <p class="panel-intro">Die Container benachrichtigen ihre eigenen Empfänger. Die Zentrale meldet, was nur sie sieht – einen Container, der schweigt – und leitet auf Wunsch die Alarme aller Kunden an eine Stelle weiter.</p>
        <form class="form" data-alerts novalidate><div class="form-error" hidden></div><div class="form-grid">
          ${field({ name: "offline", label: "Kunde nicht erreichbar und wieder da", type: "checkbox", value: al.offline, wide: true, hint: "Kritisch, wenn drei Intervalle (mind. 5 Min.) keine Zusammenfassung kommt oder der Abruf fehlschlägt." })}
          ${field({ name: "forward", label: "Alarme der Kunden weiterleiten", type: "select", value: al.forward || "", wide: true, options: [["", "Nein – nur anzeigen"], ["crit", "Nur kritische"], ["all", "Alle (Warnungen und kritische)"]], hint: "Neue Alarme und „Wieder OK“, wie sie in den Zusammenfassungen ankommen (also mit bis zu einem Intervall Verzögerung)." })}
        </div><div><button class="btn" type="submit">Speichern</button></div></form></div>
      <div class="panel"><div class="panel-head"><div class="panel-title">Benachrichtigungen</div></div>
        <p class="panel-intro">Wohin die Zentrale meldet. Mehrere Wege gleichzeitig sind möglich; „Testnachricht senden“ prüft die Eingaben, ohne zu speichern.</p>
        <form class="form" data-notify novalidate><div class="form-error" hidden></div>
          <div class="form-grid">
            ${field({ name: "min_severity", label: "Melden ab", type: "select", value: n.min_severity || "warning", options: [["info", "Alles – auch „Wieder da“ und Systemmeldungen"], ["warning", "Warnungen und kritische"], ["critical", "Nur kritische"]], wide: true })}
          </div>
          <div class="section"><div class="section-title">E-Mail</div><div class="form-grid">
            ${field({ name: "mail_enabled", label: "Per E-Mail", type: "checkbox", value: n.mail_enabled, wide: true })}
            ${field({ name: "smtp_host", label: "SMTP-Server", value: n.smtp_host, mono: true, placeholder: "smtp.example.org" })}
            ${field({ name: "smtp_port", label: "Port", type: "number", value: n.smtp_port || 587 })}
            ${field({ name: "smtp_security", label: "Verschlüsselung", type: "select", value: n.smtp_security || "starttls", options: [["starttls", "STARTTLS (587)"], ["tls", "TLS (465)"], ["none", "keine"]] })}
            ${field({ name: "smtp_user", label: "Benutzer", value: n.smtp_user })}
            ${field({ name: "smtp_password", label: "Passwort", type: "password", placeholder: has("smtp_password") ? "unverändert" : "" })}
            ${field({ name: "mail_from", label: "Absender", value: n.mail_from, placeholder: "zentrale@example.org" })}
            ${field({ name: "mail_to", label: "Empfänger", value: n.mail_to, placeholder: "ich@example.org, …", wide: true })}
            ${field({ name: "mail_links", label: "Knopf „Ansehen“ in Mails", type: "checkbox", value: n.mail_links, wide: true })}
          </div></div>
          <div class="section"><div class="section-title">Push</div><div class="form-grid">
            ${field({ name: "hook_enabled", label: "Per Push (ntfy, Gotify, Webhook)", type: "checkbox", value: n.hook_enabled, wide: true })}
            ${field({ name: "hook_kind", label: "Art", type: "select", value: n.hook_kind || "ntfy", options: [["ntfy", "ntfy"], ["gotify", "Gotify"], ["json", "Webhook (JSON)"]] })}
            ${field({ name: "hook_url", label: "URL", value: n.hook_url, mono: true, placeholder: "https://ntfy.sh/mein-thema", wide: true })}
            ${field({ name: "hook_token", label: "Token (optional)", type: "password", placeholder: has("hook_token") ? "unverändert" : "" })}
          </div></div>
          <div class="section"><div class="section-title">Telegram</div><div class="form-grid">
            ${field({ name: "telegram_enabled", label: "Per Telegram", type: "checkbox", value: n.telegram_enabled, wide: true, hint: "Bot bei @BotFather anlegen (/newbot), dem Bot eine Nachricht schreiben oder ihn in die Gruppe aufnehmen – dann „Chat-ID ermitteln“." })}
            ${field({ name: "telegram_token", label: "Bot-Token", type: "password", mono: true, placeholder: has("telegram_token") ? "unverändert" : "123456789:AA…", wide: true })}
            ${field({ name: "telegram_chat", label: "Chat-ID", value: n.telegram_chat, mono: true, placeholder: "z. B. 123456789 oder -100…", button: "Chat-ID ermitteln", wide: true })}
            ${field({ type: "html", name: "telegram_found", wide: true, html: `<div data-tg-chats></div>` })}
          </div></div>
          <div class="flex"><button class="btn" type="submit">Speichern</button><button class="btn gray" type="button" data-test>Testnachricht senden</button></div>
        </form></div>
      <div class="panel"><div class="panel-head"><div class="panel-title">Lebenszeichen</div></div>
        <p class="panel-intro">Optional: Ruft regelmäßig eine Adresse außerhalb auf, z. B. bei PK95 Uptime, Uptime Kuma oder healthchecks.io. Fällt die Zentrale selbst aus, bleiben die Aufrufe aus, und der andere Dienst schlägt Alarm.</p>
        <form class="form" data-heartbeat novalidate><div class="form-error" hidden></div><div class="form-grid">
          ${field({ name: "enabled", label: "Lebenszeichen senden", type: "checkbox", value: hbt.enabled, wide: true })}
          ${field({ name: "url", label: "Adresse", value: hbt.url, mono: true, wide: true, placeholder: "https://uptime.example.org/api/push/TOKEN", hint: "Wird mit GET aufgerufen, solange die Zentrale arbeitet und ihre Datenbank beschreibbar ist." })}
          ${field({ name: "interval", label: "Alle (Minuten)", type: "number", min: 1, max: 60, value: hbt.interval || 1, hint: "Beim anderen Dienst mindestens das Doppelte als Wartezeit einstellen." })}
        </div><div data-hb-state>${heartbeatState(hbt)}</div><div><button class="btn" type="submit">Speichern</button></div></form></div>
    </div>
    <div class="set-pane" data-spane="backup" hidden>${loadingPanel()}</div>
    <div class="set-pane" data-spane="users" hidden>${loadingPanel()}</div>
    <div class="set-pane" data-spane="account" hidden>${accountPane(pks)}</div>`;
  const stabs = qsa("[data-stab]", el);
  const showTab = (k) => {
    if (!STABS.some(([x]) => x === k)) k = "general";
    stabs.forEach((b) => { const on = b.dataset.stab === k; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
    qsa("[data-spane]", el).forEach((p) => { p.hidden = p.dataset.spane !== k; });
    history.replaceState({}, "", location.pathname + (k === "general" ? "" : "#" + k));
  };
  stabs.forEach((b) => b.onclick = () => showTab(b.dataset.stab));
  showTab(location.hash.slice(1));
  if (envv.name) qs('[name="name"]', el).disabled = true;
  if (envv.public_url) qs('[name="public_url"]', el).disabled = true;

  formSubmit(qs("[data-general]", el), async (v) => {
    const body = { retention_days: v.retention_days };
    if (!envv.name) body.name = (v.name || "").trim();
    if (!envv.public_url) body.public_url = (v.public_url || "").trim();
    await PUT("/api/settings", { general: body });
    if (!envv.name) setName(body.name);
    toast("Gespeichert.");
  }, "general");
  formSubmit(qs("[data-alerts]", el), async (v) => { await PUT("/api/settings", { alerts: { offline: v.offline, forward: v.forward } }); toast("Gespeichert."); }, "alerts");

  const nf = qs("[data-notify]", el);
  const nv = () => { const v = formValues(nf); delete v.tg_pick; v.smtp_port = Number(v.smtp_port) || 587; return { notify: v }; };
  nf.onsubmit = async (e) => { e.preventDefault(); try { showErrors(nf, null); await PUT("/api/settings", nv()); toast("Gespeichert."); } catch (err) { showErrors(nf, stripErr(err, "notify")); } };
  const tgBtn = qs('[data-fbtn="telegram_chat"]', el), tgBox = qs("[data-tg-chats]", el);
  tgBtn.onclick = () => run(tgBtn, async () => {
    showErrors(nf, null);
    tgBox.innerHTML = "";
    let r;
    try { r = await POST("/api/settings/telegram/chats", { token: qs('[name="telegram_token"]', nf).value }); }
    catch (err) { showErrors(nf, err); return; }
    const chats = r.chats || [];
    const set1 = (c) => { qs('[name="telegram_chat"]', nf).value = String(c.id); qs('[name="telegram_enabled"]', nf).checked = true; tgBox.innerHTML = ""; toast(`Chat „${c.title || c.id}“ übernommen – jetzt speichern.`); };
    if (!chats.length) { tgBox.innerHTML = callout("yellow", "Noch keine Nachricht an den Bot", "Schreib dem Bot in Telegram etwas (z. B. /start), dann noch einmal „Chat-ID ermitteln“."); return; }
    if (chats.length === 1) { set1(chats[0]); return; }
    const kind = { private: "Person", group: "Gruppe", supergroup: "Gruppe", channel: "Kanal" };
    tgBox.innerHTML = `<div class="fl">Welcher Chat?</div><div class="radio-cards">${chats.map((c, i) => `<label class="radio-card"><input type="radio" name="tg_pick" value="${i}"><span><b>${esc(c.title || String(c.id))}</b><small>${esc(kind[c.type] || c.type)} · <span class="mono">${esc(c.id)}</span></small></span></label>`).join("")}</div>`;
    qsa('[name="tg_pick"]', tgBox).forEach((x) => x.onchange = () => set1(chats[+x.value]));
  });
  qs("[data-test]", el).onclick = (e) => run(e.currentTarget, async () => {
    showErrors(nf, null);
    try { await POST("/api/settings/test", nv()); toast("Testnachricht verschickt."); }
    catch (err) { showErrors(nf, stripErr(err, "notify")); }
  });

  formSubmit(qs("[data-sessions]", el), async (v) => { await PUT("/api/settings", { sessions: { idle_minutes: Number(v.idle_minutes), max_hours: Number(v.max_hours) } }); toast("Gespeichert."); }, "sessions");
  const hbForm = qs("[data-heartbeat]", el);
  formSubmit(hbForm, async (v) => {
    const r = await PUT("/api/settings", { heartbeat: { enabled: v.enabled, url: v.url.trim(), interval: v.interval || 1 } });
    qs("[data-hb-state]", hbForm).innerHTML = heartbeatState(r.heartbeat || {});
    toast(v.enabled ? "Gespeichert. Das erste Lebenszeichen geht in spätestens 30 Sekunden hinaus." : "Gespeichert.");
  }, "heartbeat");

  const lazy = (k, fn, what) => { const box = qs(`[data-spane="${k}"]`, el); fn(box).catch((e) => { box.innerHTML = callout("red", `${what} konnten nicht geladen werden`, esc(e.message)); }); };
  lazy("backup", (box) => state.pub ? Promise.resolve(box.innerHTML = `<div class="panel">${empty("In der Demo nicht zu sehen", "Hier sichert sich die Zentrale jede Nacht selbst, und du stellst Sicherungen wieder her.")}</div>`) : backupPanel(box, () => token === pageToken), "Die Sicherungen");
  lazy("users", usersPanel, "Die Benutzer");
  bindAccount(el, pks);
};

document.addEventListener("DOMContentLoaded", render); // when boards.js has added its pages
