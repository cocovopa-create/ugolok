/* =====================================================================
   НАШ УГОЛОК — общий виджет отношений для двоих

   ШАГ 1. FIREBASE
   Вставь конфиг веб-приложения в firebaseConfig ниже
   (консоль Firebase → Project settings → General → Your apps → Web).
   Пока apiKey пустой, работает демо-режим: всё хранится в localStorage.

   Значения из конфига НЕ секрет: их видно в коде любого сайта на Firebase.
   Базу защищают не они, а вход по паролю и правила (шаг 3).
   Никогда не вставляй сюда пароли и ключи сервисных аккаунтов.

   ШАГ 2. PIN-КОД
   PIN в коде не задаётся. При первом запуске приложение попросит придумать
   его (4–6 цифр), на каждом телефоне свой.
     Поменять: Настройки → «Сменить PIN».
     Забыли: «Забыли PIN?» на экране замка (потом снова вход по паролю).
   В памяти телефона лежит не сам PIN, а его хеш (PBKDF2 с солью).
   Важно: PIN закрывает приложение от чужих глаз, но это НЕ защита базы:
   человек с доступом к браузеру может его обойти. Защита базы — шаг 3.

   ШАГ 3. ПРАВИЛА БЕЗОПАСНОСТИ
   а) Authentication → Sign-in method → включить Email/Password.
   б) Authentication → Users → Add user: создать аккаунт (один на двоих
      или каждому свой) и скопировать User UID.
   в) Authentication → Settings → User actions → снять галочку
      «Enable create (sign-up)», чтобы посторонние не регистрировались.
   г) Realtime Database → Rules: вставить правила (они же в файле
      database.rules.json), заменив UID_1 и UID_2. Если аккаунт один,
      впиши его UID в оба места.

{
  "rules": {
    "couple": {
      ".read": "auth != null && (auth.uid === 'UID_1' || auth.uid === 'UID_2')",
      ".write": "auth != null && (auth.uid === 'UID_1' || auth.uid === 'UID_2')"
    }
  }
}

   Всё, что правила не разрешают, запрещено. Не оставляйте «test mode»:
   в нём базу может читать и менять кто угодно.
   ===================================================================== */

'use strict';

const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  databaseURL: '',   // обязательно! адрес со страницы Realtime Database
  projectId: '',
  appId: '',
};

const FIREBASE_SDK_VERSION = '13.5.1';
const DB_ROOT = 'couple';                    // должен совпадать с путём в правилах
const AUTO_LOCK_AFTER_MS = 2 * 60 * 1000;    // замок после 2 минут в фоне

/* Это обычный (не module) скрипт, чтобы демо открывалось даже двойным
   кликом по index.html. Модули Firebase подгружаются через import(). */
(() => {
  const USE_FIREBASE = Boolean(firebaseConfig.apiKey);
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const PEOPLE = ['p1', 'p2'];
  const FEED_SIZE = 5;
  const PIN_ITERATIONS = 150000;

  // ключи localStorage (только настройки этого устройства и копии данных)
  const KEYS = {
    pin: 'ugolok.pin',
    fails: 'ugolok.pin-fails',
    role: 'ugolok.role',
    theme: 'ugolok.theme',
    demo: 'ugolok.demo-data',
    cache: 'ugolok.cache',
    seen: 'ugolok.seen-pings',
  };

  /* ---------------- Тексты: меняйте на свой вкус ---------------- */

  const MOODS = ['🥰', '😊', '😌', '🤗', '🥳', '😎', '🤔', '🥱', '😴', '🤒', '🥺', '😔', '😢', '😤', '😍', '🤍'];
  const CATEGORIES = { date: '💞', movie: '🎬', place: '📍', other: '✨' };

  const PHRASES = [
    'С тобой даже обычный день становится тёплым.',
    'Мне нравится, как ты смеёшься.',
    'Ты — моё любимое место.',
    'Спасибо, что ты есть.',
    'Рядом с тобой можно быть собой.',
    'Твои объятия лечат почти всё.',
    'Я горжусь тобой.',
    'Мне всегда интересно, что у тебя в мыслях.',
    'С тобой мне хочется быть лучше.',
    'Твои истории можно слушать бесконечно.',
    'Твоя улыбка — мой любимый вид.',
    'Твою заботу невозможно не почувствовать.',
    'С тобой хорошо даже молчать.',
    'Мой выбор — ты, снова и снова.',
    'Твой голос — лучший звук после долгого дня.',
    'Только с тобой мои глупые шутки смешные.',
    'Напоминаю: ты справишься. Я рядом.',
    'Обнимаю тебя мысленно, крепко и долго.',
    'Ты сегодня заслуживаешь что-нибудь вкусное.',
    'Мне нравится наше «мы».',
    'Я скучаю, даже если мы виделись недавно.',
    'Ты делаешь мир уютнее.',
    'Купон: один долгий поцелуй. Без срока действия.',
    'Купон: выбор фильма на вечер только за тобой.',
  ];

  // [вопрос, вариант, вариант, ...]
  const QUESTIONS = [
    ['Идеальный вечер вдвоём?', 'Дома под пледом', 'Долгая прогулка'],
    ['Отпуск мечты?', 'Море', 'Горы'],
    ['Завтрак в выходной?', 'Блинчики', 'Что-то солёное'],
    ['Что посмотрим сегодня?', 'Комедию', 'Триллер', 'Мультфильм'],
    ['Что наливаем?', 'Чай', 'Кофе', 'Какао'],
    ['Кто нам нужен дома?', 'Кот', 'Собака', 'Оба'],
    ['Лучшее время года для свиданий?', 'Весна', 'Лето', 'Осень', 'Зима'],
    ['Что важнее в подарке?', 'Польза', 'Эмоция'],
    ['Выходные мечты?', 'Выспаться', 'Приключение'],
    ['Сладкое или солёное?', 'Сладкое', 'Солёное'],
    ['Как смотреть сериал?', 'Всё залпом', 'По серии в день'],
    ['Как путешествуем?', 'Всё по плану', 'Спонтанно'],
    ['Кто мы по режиму?', 'Жаворонки', 'Совы'],
    ['Свидание на этой неделе?', 'Кино', 'Кафе', 'Парк', 'Игры дома'],
    ['Музыка в дороге?', 'Громко подпевать', 'Тихо слушать'],
    ['Что закажем?', 'Пиццу', 'Суши'],
    ['Дождливый день — это…', 'Уют и плед', 'Гулять по лужам'],
    ['Когда грустно, лучше всего…', 'Обняться', 'Поговорить', 'Поесть вкусного'],
    ['Как приятнее чувствовать любовь?', 'Словами', 'Делами', 'Объятиями'],
    ['Где жить мечты?', 'Дом у леса', 'Квартира в центре'],
    ['Праздники встречаем…', 'Вдвоём', 'С компанией'],
    ['Что приготовим вместе?', 'Пасту', 'Пирог', 'Суши'],
    ['Фото на память?', 'Много и везде', 'Лучше просто запомнить'],
    ['Первое дело в новом городе?', 'Найти еду', 'Гулять наугад', 'Смотреть достопримечательности'],
    ['Вечер игр: что выбираем?', 'Настолки', 'Видеоигры', 'Карты'],
    ['Какой сюрприз приятнее?', 'Неожиданный визит', 'Письмо от руки'],
    ['Идеальная температура дома?', 'Прохладно, под одеяло', 'Тепло, как летом'],
    ['Вид из окна мечты?', 'Море', 'Лес', 'Огни города'],
    ['Мороженое?', 'Ванильное', 'Шоколадное', 'Что-то странное'],
    ['Как мириться?', 'Сразу поговорить', 'Сначала выдохнуть'],
  ];

  /* ---------------- Маленькие помощники ---------------- */

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  // Создаёт элемент. Текст от людей вставляем ТОЛЬКО через textContent —
  // так чужой <script> останется обычными буквами (защита от XSS).
  function el(tag, { text, ...attributes } = {}, ...children) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  const storage = {
    get(key, fallback = null) {
      try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      try { localStorage.removeItem(key); } catch { /* приватный режим */ }
    },
  };

  const isObject = (value) => value !== null && typeof value === 'object';
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pad2 = (number) => String(number).padStart(2, '0');

  // Русские окончания: plural(5, 'день', 'дня', 'дней') → 'дней'
  function plural(number, one, few, many) {
    const last = Math.abs(number) % 10;
    const lastTwo = Math.abs(number) % 100;
    if (last === 1 && lastTwo !== 11) return one;
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
    return many;
  }

  const formatDate = (time, withYear = false) =>
    new Date(time).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(withYear && { year: 'numeric' }) });

  const formatTime = (time) => new Date(time).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  // «5 минут назад», «вчера в 21:03»
  function ago(time) {
    const passed = Date.now() - time;
    if (passed < 60000) return 'только что';
    if (passed < HOUR) {
      const minutes = Math.floor(passed / 60000);
      return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
    }
    const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const date = new Date(time);
    const days = Math.round((midnight(new Date()) - midnight(date)) / DAY);
    if (days === 0) return `сегодня в ${formatTime(time)}`;
    if (days === 1) return `вчера в ${formatTime(time)}`;
    const otherYear = date.getFullYear() !== new Date().getFullYear();
    return `${formatDate(time, otherYear)} в ${formatTime(time)}`;
  }

  // значение для <input type="datetime-local"> и обратно
  function toInputValue(time) {
    if (!time) return '';
    const d = new Date(time);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  const fromInputValue = (value) => (value ? new Date(value).getTime() : 0);

  // одна и та же дата у обоих, даже в разных часовых поясах (UTC)
  const todayKey = () => new Date().toISOString().slice(0, 10);

  /* ---------------- Данные ---------------- */

  const emptyData = () => ({
    settings: { name1: '', name2: '', startAt: 0, meetAt: 0, meetTitle: '' },
    moods: {}, pings: {}, notes: {}, phrases: {}, wishes: {}, answers: {},
  });

  // Firebase не хранит пустые объекты, поэтому достраиваем их сами
  function normalize(raw) {
    const data = emptyData();
    if (!isObject(raw)) return data;
    Object.assign(data.settings, raw.settings);
    for (const key of ['moods', 'pings', 'notes', 'phrases', 'wishes', 'answers']) {
      if (isObject(raw[key])) data[key] = raw[key];
    }
    return data;
  }

  // записывает value по пути 'notes/abc'; null — удалить
  function setAt(target, path, value) {
    const keys = path.split('/');
    const last = keys.pop();
    let node = target;
    for (const key of keys) {
      if (!isObject(node[key])) node[key] = {};
      node = node[key];
    }
    if (value === null) delete node[last];
    else node[last] = value;
  }

  const sortedByTime = (collection) =>
    Object.entries(collection)
      .filter(([, item]) => isObject(item) && item.text)
      .map(([id, item]) => ({ ...item, id }))
      .sort((a, b) => b.at - a.at);

  /* ---------------- Хранилище: демо-режим (localStorage) ---------------- */

  function createLocalStore() {
    let data = normalize(storage.get(KEYS.demo));
    let notify = () => {};

    function commit() {
      if (!storage.set(KEYS.demo, data)) toast('Браузер не даёт сохранять данные. Возможно, включён приватный режим.');
      notify(normalize(data));
    }

    // две вкладки одного браузера тоже обновляют друг друга
    window.addEventListener('storage', (event) => {
      if (event.key !== KEYS.demo) return;
      data = normalize(storage.get(KEYS.demo));
      notify(normalize(data));
    });

    return {
      mode: 'local',
      subscribe(callback) { notify = callback; callback(normalize(data)); },
      set(path, value) { setAt(data, path, value); commit(); },
      push(path, value) { setAt(data, `${path}/${newId()}`, value); commit(); },
      remove(path) { setAt(data, path, null); commit(); },
      replaceAll(next) { data = normalize(next); commit(); },
    };
  }

  /* ---------------- Хранилище: Firebase Realtime Database ---------------- */

  async function createFirebaseStore() {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
    const [appSdk, authSdk, dbSdk] = await Promise.all([
      import(`${base}/firebase-app.js`),
      import(`${base}/firebase-auth.js`),
      import(`${base}/firebase-database.js`),
    ]);
    const app = appSdk.initializeApp(firebaseConfig);
    const auth = authSdk.getAuth(app);
    const db = dbSdk.getDatabase(app);
    const at = (path) => dbSdk.ref(db, path ? `${DB_ROOT}/${path}` : DB_ROOT);

    let data = normalize(storage.get(KEYS.cache));   // последняя известная копия
    let synced = false;                              // пришли ли свежие данные
    let notify = () => {};
    let unsubscribers = [];

    // пока сервер ещё не ответил (нет сети), показываем изменения сразу
    function preview(path, value) {
      if (synced) return;
      setAt(data, path, value);
      notify(normalize(data));
    }
    const report = (promise) => promise.catch((error) => {
      console.error(error);
      toast(errorText(error), 6000);
    });

    return {
      mode: 'firebase',
      async currentUser() { await auth.authStateReady(); return auth.currentUser; },
      signIn: (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
      async signOut() {
        unsubscribers.forEach((off) => off());
        storage.remove(KEYS.cache);
        await authSdk.signOut(auth);
      },
      subscribe(callback, { onStatus, onDenied }) {
        notify = callback;
        notify(normalize(data));
        unsubscribers = [
          // одна подписка на всё: любое изменение прилетает мгновенно
          dbSdk.onValue(at(''), (snapshot) => {
            synced = true;
            data = normalize(snapshot.val());
            storage.set(KEYS.cache, data);
            notify(normalize(data));
          }, onDenied),
          dbSdk.onValue(dbSdk.ref(db, '.info/connected'), (snapshot) => onStatus(snapshot.val() === true)),
        ];
      },
      set(path, value) { preview(path, value); return report(dbSdk.set(at(path), value)); },
      push(path, value) {
        const node = dbSdk.push(at(path));
        preview(`${path}/${node.key}`, value);
        return report(dbSdk.set(node, value));
      },
      remove(path) { preview(path, null); return report(dbSdk.remove(at(path))); },
      replaceAll(next) { return report(dbSdk.set(at(''), next)); },
    };
  }

  function errorText(error) {
    const text = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
    if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(text)) return 'Неверный email или пароль.';
    if (text.includes('invalid-email')) return 'Проверь, правильно ли написан email.';
    if (text.includes('too-many-requests')) return 'Слишком много попыток. Подожди пару минут.';
    if (text.includes('network')) return 'Нет связи. Проверь интернет.';
    if (text.includes('operation-not-allowed')) return 'В Firebase не включён вход Email/Password.';
    if (text.includes('api-key')) return 'Неверный apiKey в firebaseConfig.';
    if (text.includes('permission')) return 'Нет доступа к базе. Проверь, что твой UID есть в правилах.';
    return 'Не получилось. Подробности в консоли браузера.';
  }

  /* ---------------- Состояние ---------------- */

  let store = null;
  let storeReady = null;
  let state = emptyData();
  let role = storage.get(KEYS.role);          // 'p1' или 'p2'
  let pinRecord = storage.get(KEYS.pin);      // { salt, hash, length }
  let started = false;
  let locked = false;
  let online = true;
  let denied = false;

  const partner = () => (role === 'p1' ? 'p2' : 'p1');
  const nameOf = (who) => (who === 'p2' ? state.settings.name2 || 'Профиль 2' : state.settings.name1 || 'Профиль 1');

  function setRole(next) {
    role = next;
    storage.set(KEYS.role, next);
  }

  /* ---------------- Экраны ---------------- */

  function showScreen(name) {
    for (const id of ['splash', 'auth', 'lock', 'role']) $(`#screen-${id}`).hidden = id !== name;
    $('#app').hidden = name !== 'app';
  }

  function showSplash(message, canRetry = false) {
    showScreen('splash');
    $('#splash-text').textContent = message;
    $('#splash-retry').hidden = !canRetry;
  }

  /* ---------------- PIN-код ---------------- */

  const toHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((pair) => parseInt(pair, 16)));

  async function hashPin(pin, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const params = { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: PIN_ITERATIONS };
    return toHex(await crypto.subtle.deriveBits(params, key, 256));
  }

  async function savePin(pin) {
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    pinRecord = { salt, hash: await hashPin(pin, salt), length: pin.length };
    storage.set(KEYS.pin, pinRecord);
  }

  const secondsBlocked = () =>
    Math.max(0, Math.ceil((storage.get(KEYS.fails, { until: 0 }).until - Date.now()) / 1000));

  const pinFailText = () =>
    secondsBlocked() ? `Слишком много попыток. Подожди ${secondsBlocked()} с.` : 'Неверный PIN';

  async function checkPin(pin) {
    if (secondsBlocked()) return false;
    if ((await hashPin(pin, pinRecord.salt)) === pinRecord.hash) {
      storage.remove(KEYS.fails);
      return true;
    }
    const fails = storage.get(KEYS.fails, { count: 0, until: 0 });
    fails.count += 1;
    if (fails.count % 5 === 0) fails.until = Date.now() + 30000;   // пауза после 5 ошибок
    storage.set(KEYS.fails, fails);
    return false;
  }

  // цифровая клавиатура: askPin() ждёт, пока человек введёт код
  const keypad = { value: '', length: 0, resolve: null };

  function askPin({ title, hint = '', length = 0, secondary = '', error = '' }) {
    showScreen('lock');
    $('#pin-title').textContent = title;
    $('#pin-hint').textContent = hint;
    $('#pin-error').textContent = error;
    $('#pin-secondary').textContent = secondary;
    $('#pin-secondary').hidden = !secondary;
    keypad.value = '';
    keypad.length = length;      // 0 — длина ещё неизвестна
    drawDots();
    const dots = $('#pin-dots');
    dots.classList.remove('shake');
    if (error) {
      void dots.offsetWidth;     // перезапуск анимации
      dots.classList.add('shake');
    }
    return new Promise((resolve) => { keypad.resolve = resolve; });
  }

  function answerPin(result) {
    const { resolve } = keypad;
    keypad.resolve = null;
    resolve?.(result);
  }

  function pressKey(key) {
    if (!keypad.resolve) return;
    const max = keypad.length || 6;
    if (key === 'ok') {
      if (keypad.value.length < 4) $('#pin-error').textContent = 'Минимум 4 цифры';
      else answerPin({ pin: keypad.value });
      return;
    }
    if (key === 'back') keypad.value = keypad.value.slice(0, -1);
    else if (keypad.value.length < max) keypad.value += key;
    $('#pin-error').textContent = '';
    drawDots();
    if (keypad.value.length === max) answerPin({ pin: keypad.value });
  }

  function drawDots() {
    const total = keypad.length || Math.max(4, keypad.value.length);
    const dots = Array.from({ length: total }, (_, i) => el('i', { class: i < keypad.value.length ? 'on' : '' }));
    $('#pin-dots').replaceChildren(...dots);
    $('#pin-dots').setAttribute('aria-label', `Введено цифр: ${keypad.value.length}`);
  }

  async function createPin({ cancellable = false } = {}) {
    const secondary = cancellable ? 'Отмена' : '';
    let error = '';
    for (;;) {
      const first = await askPin({ title: 'Придумай PIN', hint: '4–6 цифр, затем ✓', secondary, error });
      if (first.secondary) return false;
      const second = await askPin({ title: 'Повтори PIN', length: first.pin.length, secondary });
      if (second.secondary) return false;
      if (first.pin === second.pin) {
        await savePin(first.pin);
        storage.remove(KEYS.fails);
        return true;
      }
      error = 'PIN не совпал, начнём заново';
    }
  }

  async function unlock() {
    let error = '';
    for (;;) {
      const answer = await askPin({ title: 'Введи PIN', length: pinRecord.length, secondary: 'Забыли PIN?', error });
      if (answer.secondary) {
        await forgotPin();
        error = '';
        continue;
      }
      if (await checkPin(answer.pin)) return;
      error = pinFailText();
    }
  }

  async function forgotPin() {
    const question = USE_FIREBASE
      ? 'Сбросить PIN? Устройство отключится, и нужно будет снова войти по email и паролю. Общие данные останутся.'
      : 'Сбросить PIN? В демо-режиме данные лежат только здесь, поэтому они удалятся вместе с PIN.';
    if (!window.confirm(question)) return;
    if (USE_FIREBASE) {
      try {
        await (await storeReady).signOut();       // без этого замок можно было бы обойти
      } catch {
        toast('Нет связи с Firebase. Подключись к интернету и попробуй ещё раз.');
        return;
      }
    } else {
      storage.remove(KEYS.demo);
    }
    resetDevice();
    await new Promise(() => {});                  // ждём перезагрузку страницы
  }

  function resetDevice() {
    [KEYS.pin, KEYS.fails, KEYS.role, KEYS.cache].forEach(storage.remove);
    location.reload();
  }

  async function lockApp() {
    if (!started || locked || !pinRecord) return;
    locked = true;
    hideToast();
    await unlock();
    locked = false;
    showScreen('app');
    checkPartnerPing();
  }

  async function changePin() {
    locked = true;
    let error = '';
    for (;;) {
      const answer = await askPin({ title: 'Текущий PIN', length: pinRecord.length, secondary: 'Отмена', error });
      if (answer.secondary) break;
      if (await checkPin(answer.pin)) {
        if (await createPin({ cancellable: true })) toast('PIN изменён');
        break;
      }
      error = pinFailText();
    }
    locked = false;
    showScreen('app');
  }

  /* ---------------- Вход и выбор профиля ---------------- */

  function signIn() {
    showScreen('auth');
    const form = $('#auth-form');
    return new Promise((resolve) => {
      form.onsubmit = async (event) => {
        event.preventDefault();
        const button = $('button', form);
        button.disabled = true;
        $('#auth-error').textContent = '';
        try {
          await store.signIn($('#auth-email').value.trim(), $('#auth-password').value);
          form.reset();
          resolve();
        } catch (error) {
          console.error(error);
          $('#auth-error').textContent = errorText(error);
        } finally {
          button.disabled = false;
        }
      };
    });
  }

  function chooseRole() {
    showScreen('role');
    return new Promise((resolve) => {
      $$('.role-btn').forEach((button) => {
        button.onclick = () => {
          setRole(button.dataset.role);
          resolve();
        };
      });
    });
  }

  /* ---------------- Отрисовка ---------------- */

  function onData(next) {
    state = next;
    render();
  }

  function render() {
    $$('[data-name]').forEach((node) => { node.textContent = nameOf(node.dataset.name); });
    // пока имени нет, не пишем «Профиль 1» на кнопке дважды
    $('.role-btn[data-role="p1"] small').hidden = !state.settings.name1;
    $('.role-btn[data-role="p2"] small').hidden = !state.settings.name2;
    if (!PEOPLE.includes(role)) return;      // профиль ещё не выбран
    $('#set-role').value = role;
    renderCounter();
    renderMeeting();
    renderMoods();
    renderPings();
    renderNotes();
    renderQuestion();
    renderPhrases();
    renderWishes();
    fillSettings();
    checkPartnerPing();
  }

  // — счётчик —
  function renderCounter() {
    const now = Date.now();
    const { startAt } = state.settings;
    const running = startAt > 0 && startAt <= now;
    $('#hero-count').hidden = !running;
    $('#thread-block').hidden = !running;
    $('#hero-empty').hidden = running;

    if (!running) {
      $('#celebrate').hidden = true;
      $('#hero-empty-title').textContent = startAt > now ? 'Всё ещё впереди' : 'Когда всё началось?';
      $('#hero-empty-text').textContent = startAt > now
        ? `Счётчик запустится ${formatDate(startAt, true)}.`
        : 'Укажите дату, и здесь пойдёт счёт дней.';
      return;
    }

    const passed = now - startAt;
    const days = Math.floor(passed / DAY);
    $('#days-num').textContent = days;
    $('#days-word').textContent = plural(days, 'день', 'дня', 'дней');
    $('#c-h').textContent = pad2(Math.floor(passed / HOUR) % 24);
    $('#c-m').textContent = pad2(Math.floor(passed / 60000) % 60);
    $('#c-s').textContent = pad2(Math.floor(passed / 1000) % 60);
    $('#since').textContent = `с ${formatDate(startAt, true)}`;
    renderMilestone(startAt, now);
  }

  // прибавляет месяцы: 31 августа + 6 месяцев = 28 (29) февраля
  function addMonths(time, months) {
    const date = new Date(time);
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + months);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, lastDay));
    return date.getTime();
  }

  function monthsLabel(months) {
    const years = months / 12;
    if (years === 0.5) return 'полгода';
    if (years === 1.5) return 'полтора года';
    if (Number.isInteger(years)) return `${years} ${plural(years, 'год', 'года', 'лет')}`;
    return `${String(years).replace('.', ',')} года`;
  }

  // круглые даты: каждые 50 дней и каждые полгода
  function findMilestones(startAt, now) {
    const marks = [{ at: startAt, label: 'начало' }];
    const passed = Math.floor((now - startAt) / DAY / 50) * 50;
    if (passed > 0) marks.push({ at: startAt + passed * DAY, label: `${passed} дней` });
    marks.push({ at: startAt + (passed + 50) * DAY, label: `${passed + 50} дней` });
    for (let months = 6; months <= 1200; months += 6) {
      const at = addMonths(startAt, months);
      marks.push({ at, label: monthsLabel(months) });
      if (at > now) break;
    }
    marks.sort((a, b) => a.at - b.at);
    const upcoming = marks.filter((mark) => mark.at > now);
    return { previous: marks.filter((mark) => mark.at <= now).pop(), next: upcoming[0], after: upcoming[1] };
  }

  function renderMilestone(startAt, now) {
    const { previous, next, after } = findMilestones(startAt, now);
    const left = next.at - now;
    const days = Math.ceil(left / DAY);
    const otherYear = new Date(next.at).getFullYear() !== new Date(now).getFullYear();

    $('#thread-from').textContent = previous.label;
    $('#thread-to').textContent = next.label;
    $('#milestone-text').textContent = left < DAY
      ? `Меньше суток до отметки «${next.label}»!`
      : `До отметки «${next.label}» ${plural(days, 'остался', 'осталось', 'осталось')} ${days} ${plural(days, 'день', 'дня', 'дней')}, это ${formatDate(next.at, otherYear)}`;
    $('#milestone-after').textContent = after ? `Потом будет «${after.label}», ${formatDate(after.at, true)}` : '';

    const reachedToday = previous.at > startAt && now - previous.at < DAY;
    $('#celebrate').hidden = !reachedToday;
    $('#celebrate').textContent = reachedToday ? `🎉 Сегодня у вас ${previous.label}!` : '';

    // сердечко едет по нити от прошлой отметки к следующей
    const share = Math.min(1, Math.max(0, (now - previous.at) / (next.at - previous.at)));
    try {
      const path = $('#thread-done');
      const length = path.getTotalLength();
      path.style.strokeDasharray = `${length * share} ${length}`;
      const point = path.getPointAtLength(length * share);
      $('#thread-heart').setAttribute('transform', `translate(${point.x} ${point.y})`);
    } catch {
      // некоторые браузеры не измеряют скрытый SVG: нарисуем на следующей секунде
    }
  }

  // — обратный отсчёт —
  function renderMeeting() {
    const { meetAt, meetTitle } = state.settings;
    const left = meetAt - Date.now();
    const running = meetAt > 0 && left > 0;
    $('#meet-timer').hidden = !running;

    if (running) {
      const parts = {
        d: [Math.floor(left / DAY), 'день', 'дня', 'дней'],
        h: [Math.floor(left / HOUR) % 24, 'час', 'часа', 'часов'],
        m: [Math.floor(left / 60000) % 60, 'минута', 'минуты', 'минут'],
        s: [Math.floor(left / 1000) % 60, 'секунда', 'секунды', 'секунд'],
      };
      for (const [id, [value, ...words]] of Object.entries(parts)) {
        $(`#m-${id}`).textContent = id === 'd' ? value : pad2(value);
        $(`#m-${id}w`).textContent = plural(value, ...words);
      }
    }

    let note = 'Эта встреча уже позади. Пора назначить новую.';
    if (!meetAt) note = 'Дата пока не назначена.';
    else if (running) note = [meetTitle, `${formatDate(meetAt)} в ${formatTime(meetAt)}`].filter(Boolean).join(', ');
    else if (-left < DAY) note = 'Этот момент настал. Хорошей встречи! 💞';
    $('#meet-note').textContent = note;
  }

  // подпись «5 минут назад», которая сама обновляется
  function setTime(node, at, fallback = '') {
    if (at) {
      node.dataset.at = at;
      node.textContent = ago(at);
    } else {
      delete node.dataset.at;
      node.textContent = fallback;
    }
  }

  // — настроения —
  function renderMoods() {
    for (const who of PEOPLE) {
      const tile = $(`#mood-${who}`);
      const mood = state.moods[who];
      const mine = who === role;
      tile.disabled = !mine;
      $('.mood-emoji', tile).textContent = mood?.emoji || '💭';
      $('.mood-name', tile).textContent = mine ? `${nameOf(who)} (ты)` : nameOf(who);
      $('.mood-text', tile).textContent = mood ? mood.text || '' : mine ? 'Как ты сегодня?' : 'Пока тишина';
      setTime($('.mood-time', tile), mood?.at, mine ? 'нажми, чтобы ответить' : '');
    }
  }

  let chosenEmoji = MOODS[0];

  function drawEmojiGrid() {
    $('#emoji-grid').replaceChildren(...MOODS.map((emoji) => {
      const button = el('button', { type: 'button', role: 'radio', 'aria-checked': String(emoji === chosenEmoji), text: emoji });
      button.addEventListener('click', () => {
        chosenEmoji = emoji;
        drawEmojiGrid();
      });
      return button;
    }));
  }

  function openMoodEditor() {
    chosenEmoji = state.moods[role]?.emoji || MOODS[0];
    $('#mood-text').value = state.moods[role]?.text || '';
    drawEmojiGrid();
    $('#mood-form').hidden = false;
    $('#mood-form').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // — «подумал о тебе» —
  const seenPings = storage.get(KEYS.seen, {});

  function renderPings() {
    for (const who of PEOPLE) setTime($(`#ping-${who}`), state.pings[who], 'ещё не было');
  }

  // показываем новую весточку один раз и только на открытом приложении
  function checkPartnerPing() {
    if (!started || locked || document.hidden) return;
    const other = partner();
    const at = state.pings[other] || 0;
    if (at <= (seenPings[other] || 0)) return;
    seenPings[other] = at;
    storage.set(KEYS.seen, seenPings);
    const old = Date.now() - at > 5 * 60000;
    toast(`💗 ${nameOf(other)}: «Думаю о тебе»${old ? `, ${ago(at)}` : ''}`, 6000);
    floatHearts();
    navigator.vibrate?.([40, 60, 40]);
  }

  function floatHearts() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < 12; i += 1) {
      const heart = el('span', { class: i % 2 ? 'who-p1' : 'who-p2', text: '\u2665\uFE0E' });
      heart.style.left = `${8 + Math.random() * 80}%`;
      heart.style.fontSize = `${18 + Math.random() * 24}px`;
      heart.style.animationDelay = `${Math.random() * 0.5}s`;
      heart.addEventListener('animationend', () => heart.remove());
      $('#hearts').append(heart);
    }
  }

  // — записки —
  function deleteButton(path, label) {
    const button = el('button', { type: 'button', class: 'del', 'aria-label': label, text: '✕' });
    button.addEventListener('click', () => {
      if (window.confirm(`${label}?`)) store.remove(path);
    });
    return button;
  }

  function renderNotes() {
    const [current, ...older] = sortedByTime(state.notes);
    $('#note-text').textContent = current ? current.text : 'Здесь появится ваша первая записка.';
    $('#note-meta').replaceChildren();
    if (current) {
      const time = el('time');
      setTime(time, current.at);
      $('#note-meta').append(`${nameOf(current.author)}, `, time);
    }
    $('#note-delete').hidden = current?.author !== role;
    $('#note-delete').dataset.id = current?.id || '';

    $('#feed-title').hidden = older.length === 0;
    $('#note-feed').replaceChildren(...older.slice(0, FEED_SIZE).map((note) => {
      const time = el('time');
      setTime(time, note.at);
      const item = el('li', { class: note.author === 'p2' ? 'who-p2' : 'who-p1' },
        el('div', {},
          el('p', { class: 'feed-text', text: note.text }),
          el('p', { class: 'muted' }, `${nameOf(note.author)}, `, time)));
      if (note.author === role) item.append(deleteButton(`notes/${note.id}`, 'Удалить записку'));
      return item;
    }));
  }

  // — вопрос дня —
  let shownQuestionDay = '';

  function renderQuestion() {
    const day = todayKey();
    shownQuestionDay = day;
    const [question, ...options] = QUESTIONS[Math.floor(Date.parse(day) / DAY) % QUESTIONS.length];
    const answers = state.answers[day] || {};
    const mine = answers[role];
    const theirs = answers[partner()];
    const both = mine !== undefined && theirs !== undefined;

    $('#q-text').textContent = question;
    $('#q-options').replaceChildren(...options.map((label, index) => {
      const button = el('button', { type: 'button', class: 'option', 'aria-pressed': String(mine === index) },
        el('span', { text: label }));
      if (both) {
        button.disabled = true;           // ответы открыты — менять поздно
        for (const who of PEOPLE) {
          if (answers[who] === index) button.append(el('b', { class: `tag who-${who}`, text: nameOf(who) }));
        }
      }
      button.addEventListener('click', () => store.set(`answers/${day}/${role}`, index));
      return button;
    }));

    let status = 'Ответы откроются, когда выберете оба.';
    if (both) status = mine === theirs ? 'Совпали! 💞' : 'Разные ответы. Будет что обсудить.';
    else if (mine !== undefined) status = `Ждём ответ: ${nameOf(partner())}. Пока можно передумать.`;
    else if (theirs !== undefined) status = `${nameOf(partner())}: ответ уже есть. Выбери свой, чтобы его увидеть.`;
    $('#q-status').textContent = status;

    const full = Object.values(state.answers).filter((a) => a.p1 !== undefined && a.p2 !== undefined);
    const same = full.filter((a) => a.p1 === a.p2).length;
    $('#q-score').textContent = full.length ? `Совпадений за всё время: ${same} из ${full.length}` : '';
  }

  // — банка —
  let lastPhrase = '';

  function renderPhrases() {
    const custom = sortedByTime(state.phrases);
    $('#phrase-count').textContent = `Ваши фразы: ${custom.length}`;
    $('#phrase-list').replaceChildren(...custom.map((phrase) =>
      el('li', { class: phrase.author === 'p2' ? 'who-p2' : 'who-p1' },
        el('p', { class: 'feed-text', text: phrase.text }),
        deleteButton(`phrases/${phrase.id}`, 'Удалить фразу'))));
  }

  function drawPhrase() {
    const standard = PHRASES.map((text) => ({ text }));
    const custom = sortedByTime(state.phrases).filter((p) => p.text !== lastPhrase);
    // свои фразы выпадают чаще: примерно каждая вторая карточка из них
    const pool = custom.length && Math.random() < 0.5 ? custom : standard.filter((p) => p.text !== lastPhrase);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    lastPhrase = pick.text;

    const card = $('#jar-card');
    $('#jar-text').textContent = pick.text;
    $('#jar-meta').textContent = pick.author ? `Автор: ${nameOf(pick.author)}` : 'Из стартового набора';
    card.hidden = false;
    card.classList.remove('pop');
    void card.offsetWidth;
    card.classList.add('pop');
  }

  // — хочу с тобой —
  let wishFilter = 'all';

  function renderWishes() {
    const all = sortedByTime(state.wishes);
    const done = all.filter((wish) => wish.done).length;
    $('#wish-progress').textContent = all.length ? `Сделано ${done} из ${all.length}` : '';

    const visible = all
      .filter((wish) => wishFilter === 'all' || wish.cat === wishFilter)
      .sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)));

    $('#wish-empty').textContent = visible.length
      ? ''
      : all.length ? 'В этой категории пока пусто.' : 'Добавьте первую идею: кафе, фильм или прогулку.';

    $('#wish-list').replaceChildren(...visible.map((wish) => {
      const box = el('input', { type: 'checkbox', id: `wish-${wish.id}` });
      box.checked = Boolean(wish.done);
      box.addEventListener('change', () => store.set(`wishes/${wish.id}/done`, box.checked));
      const label = el('label', { for: `wish-${wish.id}` },
        el('span', { 'aria-hidden': 'true', text: CATEGORIES[wish.cat] || CATEGORIES.other }),
        el('span', { class: 'wish-text', text: wish.text }));
      return el('li', { class: wish.done ? 'done' : '' }, box, label, deleteButton(`wishes/${wish.id}`, 'Удалить идею'));
    }));
  }

  // — настройки —
  let settingsDirty = false;   // человек что-то печатает — не перетираем
  let settingsShown = {};      // что было в форме до правок

  const readSettingsForm = () => ({
    name1: $('#set-name1').value.trim(),
    name2: $('#set-name2').value.trim(),
    startAt: fromInputValue($('#set-start').value),
    meetAt: fromInputValue($('#set-meet').value),
    meetTitle: $('#set-meet-title').value.trim(),
  });

  function fillSettings() {
    if (settingsDirty) return;
    const s = state.settings;
    $('#set-name1').value = s.name1 || '';
    $('#set-name2').value = s.name2 || '';
    $('#set-start').value = toInputValue(s.startAt);
    $('#set-meet').value = toInputValue(s.meetAt);
    $('#set-meet-title').value = s.meetTitle || '';
    settingsShown = readSettingsForm();
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    $('meta[name="theme-color"]').content = theme === 'dark' ? '#1D1930' : '#F7EEF4';
    $$('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme)));
  }

  function showStatus(connected) {
    online = connected;
    const node = $('#sync-status');
    node.textContent = denied ? 'нет доступа' : connected ? 'в сети' : 'нет связи';
    node.classList.toggle('off', !connected || denied);
  }

  function showDenied(error) {
    console.error(error);
    denied = true;
    showStatus(false);
    toast(errorText(error), 9000);
  }

  async function showModeInfo() {
    if (store.mode === 'local') {
      $('#sync-status').textContent = 'демо';
      $('#sync-status').classList.add('demo');
      $('#mode-info').textContent = 'Демо-режим: данные хранятся только в этом браузере. Чтобы видеть друг друга, заполните firebaseConfig в начале script.js.';
      return;
    }
    const user = await store.currentUser();
    $('#sign-out').hidden = false;
    $('#mode-info').textContent = `Синхронизация через Firebase. Аккаунт: ${user.email}. UID: ${user.uid}`;
  }

  /* ---------------- Экспорт и импорт ---------------- */

  function exportData() {
    const backup = { app: 'nash-ugolok', version: 1, exportedAt: new Date().toISOString(), data: state };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = el('a', { href: url, download: `nash-ugolok-${todayKey()}.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Чужому файлу не доверяем: берём только знакомые поля нужного типа
  function sanitize(raw) {
    const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
    const number = (value) => (Number.isFinite(value) && value > 0 ? value : 0);
    const author = (value) => (value === 'p2' ? 'p2' : 'p1');
    const safeKey = (key) => /^[\w-]{1,64}$/.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key);
    const collect = (source, convert) => Object.fromEntries(
      Object.entries(isObject(source) ? source : {})
        .filter(([key, item]) => safeKey(key) && isObject(item) && text(item.text, 1))
        .map(([key, item]) => [key, convert(item)]));

    const data = emptyData();
    const s = isObject(raw.settings) ? raw.settings : {};
    data.settings = {
      name1: text(s.name1, 24),
      name2: text(s.name2, 24),
      startAt: number(s.startAt),
      meetAt: number(s.meetAt),
      meetTitle: text(s.meetTitle, 60),
    };
    for (const who of PEOPLE) {
      const mood = raw.moods?.[who];
      if (isObject(mood)) data.moods[who] = { emoji: text(mood.emoji, 8), text: text(mood.text, 60), at: number(mood.at) };
      if (number(raw.pings?.[who])) data.pings[who] = raw.pings[who];
    }
    data.notes = collect(raw.notes, (n) => ({ text: text(n.text, 500), author: author(n.author), at: number(n.at) }));
    data.phrases = collect(raw.phrases, (p) => ({ text: text(p.text, 200), author: author(p.author), at: number(p.at) }));
    data.wishes = collect(raw.wishes, (w) => ({
      text: text(w.text, 120),
      cat: Object.keys(CATEGORIES).includes(w.cat) ? w.cat : 'other',
      done: w.done === true,
      author: author(w.author),
      at: number(w.at),
    }));
    for (const [day, answers] of Object.entries(isObject(raw.answers) ? raw.answers : {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isObject(answers)) continue;
      for (const who of PEOPLE) {
        if (Number.isInteger(answers[who]) && answers[who] >= 0 && answers[who] < 8) {
          data.answers[day] = { ...data.answers[day], [who]: answers[who] };
        }
      }
    }
    return data;
  }

  async function importData(file) {
    let backup;
    try {
      if (file.size > 2000000) throw new Error('слишком большой файл');
      backup = JSON.parse(await file.text());
    } catch {
      toast('Не получилось прочитать файл. Нужен JSON из «Скачать копию».');
      return;
    }
    if (backup?.app !== 'nash-ugolok' || !isObject(backup.data)) {
      toast('Это не копия из «Нашего уголка».');
      return;
    }
    if (!window.confirm('Заменить все общие данные данными из файла?')) return;
    settingsDirty = false;
    store.replaceAll(sanitize(backup.data));
    toast('Копия восстановлена');
  }

  /* ---------------- Интерфейс ---------------- */

  let toastTimer;

  function toast(message, duration = 3000) {
    const box = $('#toast');
    box.textContent = message;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, duration);
  }

  function hideToast() {
    $('#toast').classList.remove('show');
  }

  function openTab(name) {
    $$('.tab').forEach((tab) => { tab.hidden = tab.id !== `tab-${name}`; });
    $$('.tabbar button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === name ? 'page' : 'false'));
    window.scrollTo(0, 0);
  }

  function bindEvents() {
    // замок
    $('#keypad').addEventListener('click', (event) => {
      const key = event.target.closest('button')?.dataset.key;
      if (key) pressKey(key);
    });
    $('#pin-secondary').addEventListener('click', () => answerPin({ secondary: true }));
    document.addEventListener('keydown', (event) => {
      if ($('#screen-lock').hidden) return;
      if (/^\d$/.test(event.key)) pressKey(event.key);
      else if (event.key === 'Backspace') pressKey('back');
      else if (event.key === 'Enter' && document.activeElement?.id !== 'pin-secondary') pressKey('ok');
      else return;
      event.preventDefault();
    });
    $('#lock-now').addEventListener('click', lockApp);
    $('#splash-retry').addEventListener('click', () => location.reload());

    // вкладки
    $$('.tabbar button').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));
    $$('[data-goto]').forEach((b) => b.addEventListener('click', () => {
      openTab(b.dataset.goto);
      $(`#${b.dataset.focus}`)?.focus();
    }));

    // настроение
    $$('.mood').forEach((tile) => tile.addEventListener('click', openMoodEditor));
    $('#mood-cancel').addEventListener('click', () => { $('#mood-form').hidden = true; });
    $('#mood-form').addEventListener('submit', (event) => {
      event.preventDefault();
      store.set(`moods/${role}`, { emoji: chosenEmoji, text: $('#mood-text').value.trim(), at: Date.now() });
      $('#mood-form').hidden = true;
      toast('Настроение обновлено');
    });

    // «подумал о тебе»
    let lastPing = 0;
    $('#ping-btn').addEventListener('click', () => {
      if (Date.now() - lastPing < 3000) return;      // от случайных двойных нажатий
      lastPing = Date.now();
      store.set(`pings/${role}`, lastPing);
      floatHearts();
      navigator.vibrate?.(30);
      toast(online ? 'Отправлено 💗' : 'Отправится, когда появится связь');
    });

    // записки
    $('#note-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const text = $('#note-input').value.trim();
      if (!text) return;
      store.push('notes', { text, author: role, at: Date.now() });
      $('#note-input').value = '';
      toast('Записка оставлена');
    });
    $('#note-delete').addEventListener('click', () => {
      const { id } = $('#note-delete').dataset;
      if (id && window.confirm('Удалить записку?')) store.remove(`notes/${id}`);
    });

    // банка
    $('#jar-btn').addEventListener('click', drawPhrase);
    $('#phrase-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const text = $('#phrase-input').value.trim();
      if (!text) return;
      store.push('phrases', { text, author: role, at: Date.now() });
      $('#phrase-input').value = '';
      toast('Фраза в банке');
    });

    // хочу с тобой
    $('#wish-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const text = $('#wish-input').value.trim();
      if (!text) return;
      store.push('wishes', { text, cat: $('#wish-cat').value, done: false, author: role, at: Date.now() });
      $('#wish-input').value = '';
      toast('Идея добавлена');
    });
    $$('#wish-filters .chip').forEach((chip) => chip.addEventListener('click', () => {
      wishFilter = chip.dataset.filter;
      $$('#wish-filters .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
      renderWishes();
    }));

    // настройки
    $('#settings-form').addEventListener('input', () => { settingsDirty = true; });
    $('#settings-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const next = readSettingsForm();
      const before = settingsShown;
      settingsDirty = false;
      // отправляем только изменённое здесь, чтобы не затереть правки партнёра
      for (const [key, value] of Object.entries(next)) {
        if (value !== before[key]) store.set(`settings/${key}`, value);
      }
      fillSettings();
      toast('Настройки сохранены');
    });
    $('#set-role').addEventListener('change', (event) => {
      setRole(event.target.value);
      $('#mood-form').hidden = true;
      render();
      toast(`Теперь это устройство: ${nameOf(role)}`);
    });
    $$('[data-theme-set]').forEach((b) => b.addEventListener('click', () => {
      storage.set(KEYS.theme, b.dataset.themeSet);
      applyTheme(b.dataset.themeSet);
    }));
    $('#change-pin').addEventListener('click', changePin);
    $('#sign-out').addEventListener('click', async () => {
      if (!window.confirm('Отключить это устройство? Понадобится снова войти по паролю и придумать PIN.')) return;
      await store.signOut();
      resetDevice();
    });
    $('#export-btn').addEventListener('click', exportData);
    $('#import-btn').addEventListener('click', () => $('#import-file').click());
    $('#import-file').addEventListener('change', (event) => {
      const [file] = event.target.files;
      if (file) importData(file);
      event.target.value = '';
    });

    // установка на главный экран (Android/Chrome) и подсказка для iPhone
    let installPrompt = null;
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      installPrompt = event;
      $('#install-btn').hidden = false;
    });
    $('#install-btn').addEventListener('click', async () => {
      await installPrompt?.prompt();
      installPrompt = null;
      $('#install-btn').hidden = true;
    });
    $('#ios-hint').hidden = !(/iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone);

    // замок после долгого отсутствия
    let hiddenSince = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenSince = Date.now();
      else if (hiddenSince && Date.now() - hiddenSince > AUTO_LOCK_AFTER_MS) lockApp();
      else checkPartnerPing();
    });
  }

  // раз в секунду: часы, отсчёт, подписи «N минут назад»
  function tick() {
    if (document.hidden || !PEOPLE.includes(role)) return;
    renderCounter();
    renderMeeting();
    if (todayKey() !== shownQuestionDay) renderQuestion();
    if (new Date().getSeconds() % 15 === 0) {
      $$('[data-at]').forEach((node) => { node.textContent = ago(Number(node.dataset.at)); });
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch((error) => console.warn('Service worker не установлен:', error));
    }
  }

  /* ---------------- Запуск ---------------- */

  async function boot() {
    applyTheme(storage.get(KEYS.theme) || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
    bindEvents();
    registerServiceWorker();

    if (!window.isSecureContext || !window.crypto?.subtle) {
      showSplash('Открой приложение по https (например, на GitHub Pages) или на localhost: без этого не работает PIN-код.');
      return;
    }
    if (USE_FIREBASE && !firebaseConfig.databaseURL) {
      showSplash('В firebaseConfig не хватает databaseURL. Скопируй адрес со страницы Realtime Database и добавь его в script.js.');
      return;
    }

    storeReady = USE_FIREBASE ? createFirebaseStore() : Promise.resolve(createLocalStore());
    storeReady.catch(() => {});          // ошибку покажем после замка

    if (pinRecord) await unlock();       // 1. замок
    showSplash('Открываем ваш уголок…');

    try {
      store = await storeReady;          // 2. хранилище
    } catch (error) {
      console.error(error);
      showSplash('Не получилось запустить Firebase. Проверь интернет и firebaseConfig в script.js.', true);
      return;
    }
    if (store.mode === 'firebase' && !(await store.currentUser())) await signIn();   // 3. вход

    store.subscribe(onData, { onStatus: showStatus, onDenied: showDenied });
    await showModeInfo();
    if (!pinRecord) await createPin();                     // 4. первый PIN
    if (!PEOPLE.includes(role)) await chooseRole();        // 5. профиль

    started = true;
    showScreen('app');
    openTab('home');
    render();
    setInterval(tick, 1000);
  }

  boot();
})();
