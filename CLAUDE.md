# GandolaChat — карта проекта (для Клода)

**Полное описание проекта с нуля — `docs/ARCHITECTURE.md`** (архитектура,
API, WS-протокол, модель данных, покер, звонки, пуши, Гандолиум, деплой,
тесты, ловушки); вход для любого агента — `AGENTS.md`. Этот файл — сжатые
рабочие заметки: решения хозяина, история, грабли, бэклог. Меняешь
поведение — обновляй оба.

Discord-подобный мессенджер для чата друзей. Расчётная ёмкость ~50 человек —
это ЗАПАС хозяина на друзей/родственников; реально активных 9–10 (слова
хозяина, 17.09): лимиты OpenDota/пушей/покера считать от этой цифры, но
масштабирование до ~50 не ломать. Личный проект Гандолы (Papa-Gandola). Общение — по-русски; хозяин на Windows 11, знает Java/Python.
Рабочий цикл: фича по запросу → ветка → PR → хозяин мержит → деплой по
правилам ниже. Ключевые фичи поверх мессенджера: покер, /dota-созыв и
**Гандолиум** — сезонный компендиум по рейтинговым каткам Dota 2.

## Прод-топология

- VPS (~$6). Хостовый **nginx + certbot**: `https://2-26-117-77.sslip.io` →
  `localhost:8000`. Порт 8000 наружу закрыт, всё только https/wss.
  nginx/certbot настроены НА VPS, в репо их нет.
- **docker-compose**: `db` (postgres:16, том `pgdata`) + `server` (образ из
  `server/Dockerfile`, `COPY . .`). Тома: `uploads:/app/uploads` (именованный)
  и bind `./server/web:/app/web` (PWA-бандл, деплой = скопировать файлы).
- **coturn** — СИСТЕМНЫЙ сервис на VPS (не docker). Диапазон
  min-port/max-port в `/etc/turnserver.conf` обязан совпадать с окном ufw
  (49160–49200) — уже ловили «вечное ожидание подключения» из-за этого.
- Секреты: `SECRET_KEY` (env; менять НЕЛЬЗЯ — инвалидирует все JWT),
  GH Actions: `VITE_API_URL`/`VITE_WS_URL` (https/wss!).

## Правила деплоя («что менял → что делать»)

| Менялось | Действия |
|---|---|
| `server/` | VPS: `git pull && docker compose build server && docker compose up -d server`. Миграции и синк ассетов — сами при старте. Релиз НЕ нужен |
| `client/` | Бамп версии в **двух** местах: `client/package.json` + `APP_VERSION` в `client/src/renderer/changelog.ts` (+`npm i --package-lock-only`); ТАМ ЖЕ дописать пункты в CHANGELOG — окошко «Что нового» покажется каждому один раз после обновления (Main.tsx версию берёт отсюда). **Текст «Что нового» (десктоп и мобилка) — ОБЕЗЛИЧЕННО**: его читают все друзья, автор для них — хозяин; никаких «как договаривались», «по просьбе», «ты просил» и прочих следов переписки с хозяином (его просьба 31.10 после «(пошлыми, как договаривались)» в 2.3.19). После мержа: `git tag v2.x.x && git push origin v2.x.x` → Actions собирает **черновик** релиза (Linux создаёт, Windows докладывает — последовательно, гонку уже чинили) → хозяин жмёт Publish release |
| `mobile/` | PWA: на VPS после `git pull`: `cd mobile && npm ci && npm run build:web && rm -rf ../server/web/* && cp -r dist/* ../server/web/` (bind-mount, рестарт не нужен; Node ≥ 20.19 для SDK 57; `rm` — иначе старые хэшированные бандлы копятся; `npm ci` требует lock в синке с package.json — при бампе версии mobile обновлять и lock: `npm i --package-lock-only`). Скрипт `postbuild-web.js` префиксует пути `/app`. В `build:web` `--clear` ОБЯЗАТЕЛЕН: манифест (version, extra) инлайнится в expo-constants на этапе трансформации, а кэш Metro в /tmp его в ключ не включает — без сброса PWA после бампа показывала старую версию (0.9.0 при 0.9.2 в app.json). Нативный Android: изменение mobile/app.json\|package.json\|eas.json в main (или тег `mobile-v*`) → Actions ждёт сборку EAS и сам публикует APK в скользящий релиз **mobile-latest** — постоянная ссылка `releases/download/mobile-latest/gandolachat.apk` (на неё смотрит QR в профиле десктопа). При новом APK поднимать И version, И versionCode (appVersionSource: local), а при НАТИВНОМ изменении — ещё и runtimeVersion (грабля №11). Версия mobile своя (0.9.x). **Тестовая сборка с ветки БЕЗ публикации**: Actions → Mobile Release → Run workflow → ветка, publish=false → APK артефактом прогона + прямая ссылка EAS в сводке (QR — на странице сборки в expo.dev, кнопка Install); так хозяин проверяет натив на телефоне ДО мержа (merge в main = публикация в mobile-latest, куда смотрит «обнови меня» у всех). **JS-правки на тестовую сборку — без нового APK**: Actions → Mobile OTA Update → Run workflow → git-ветка PR, EAS branch `preview` → обновление получают ТОЛЬКО сборки с тем же runtimeVersion (тестовая), телефоны на старом runtime его не видят; ставится при следующем запуске приложения (открыть дважды). ВАЖНО: и тестовые сборки, и публикуемый в mobile-latest APK Actions собирает ОДНИМ профилем `--profile preview` (канал preview), а OTA на push в main тоже уходит в EAS-ветку `preview` — то есть «preview» здесь и есть прод-канал, профиль/ветка `production` из eas.json не используются; тестовая сборка хозяина = та же сборка, что получат все, различие только в runtimeVersion (телефоны на старом натив OTA не видят). Сборка APK в Actions идёт ~1 час (eas build в облаке), потом зеркало на VPS подхватывает до 30 мин. При заметном батче правок — НОВЫЙ батч наверх `CHANGELOG_BATCHES` в `mobile/src/changelog.ts` (`{id: дата, lines: [...]}`; `CHANGELOG_ID`/`CHANGELOG` выводятся из первого) — мобильное «Что нового» показывает ТОЛЬКО свежий батч, «Список изменений» на экране «Обновления» — все с датами (до 22.12 строки копились одним списком, и окошко показывало все 40+ пунктов с сентября — хозяин заметил; версия для OTA не годится, она не меняется) |
| только docs | ничего |

Ошибся тегом: удалить И черновик релиза на GitHub, И тег
(`git tag -d vX && git push origin :refs/tags/vX`), потом заново.

## Сервер (`server/`, FastAPI + SQLAlchemy 2.0 async + PostgreSQL)

Запуск: `uvicorn app.main:app`. В Dockerfile PYTHONUNBUFFERED=1 — иначе
print-логи видны в `docker compose logs` с опозданием (не убирать).
В lifespan: alembic upgrade → синк
`assets/compendium/intro.mp4` в uploads → APScheduler-джобы.

- `app/main.py` — app, CORS, статика `/app` (PWA), WS-роут
  `/ws?token=`, джобы: cleanup_expired_messages (удаляет ТОЛЬКО сообщения с
  выставленным expires_at — обычные ВЕЧНЫЕ), поллер компендиума.
  `/uploads` — НЕ StaticFiles, а `app/uploads_static.py`: starlette 0.37
  (прибит fastapi 0.111) на Range отвечает 200 целиком, Chromium тогда не
  даёт перематывать <audio> и качает m4a целиком ради moov в хвосте.
  Своя ручка: 206 + Content-Range на одиночный диапазон (в т.ч. суффикс
  `bytes=-N`), 416, HEAD, Accept-Ranges всегда, защита от `..`. nginx на
  VPS Range сам не подкладывает (proxy_force_ranges выключен) — поэтому
  у себя, а не в конфиге, которого нет в репо.
- `app/config.py` — Settings (env/.env): DATABASE_URL, SECRET_KEY,
  UPLOAD_DIR, MAX_FILE_SIZE_MB=50, MESSAGE_TTL_DAYS (наследие, к сообщениям
  не применяется), OPENDOTA_API_KEY/STEAM_API_KEY (опц.), DOTA_POLL_MINUTES=20.
- `app/database.py` — движок, `AsyncSessionLocal(expire_on_commit=False)`.
- `app/models.py` — User (+ dota_*: steam_id64 строкой, dota_account_id
  BIGINT UNIQUE, rank_tier, linked_at; + comp_*: max_level/badge/title/color/
  frame), Chat (allow_all_write=режим канала, admin_ids JSON-строкой,
  compendium_enabled), Message (reply_to, media_group_id, expires_at),
  Reaction, chat_members, read_receipts, PushToken (Expo), PokerTable/Seat,
  DotaMatch, CompendiumProfile, QuestCompletion.
- `app/auth.py` — bcrypt + JWT, get_current_user. **Срок токена — 10 лет**
  (`ACCESS_TOKEN_EXPIRE_MINUTES`, хозяин 14.12 «уберём автоматический
  разлогин»; было 7 дней — кто неделю не открывал приложение, вылетал
  на форму входа). `/me` выдаёт свежий токен при каждом старте, клиенты
  его сохраняют. Отзыва токенов нет: выкинуть человека со всех устройств
  можно только сменой пароля + новым SECRET_KEY, а SECRET_KEY менять
  нельзя — значит, никак; утёкший токен живёт до конца срока.
  **Сброс чужого пароля — только SQL** (ручки нет): хэш —
  `docker compose exec -T server python -c "from app.auth import
  hash_password; print(hash_password('…'))"`, в базу — через переменную
  или heredoc, НЕ через `-c "… '$2b$12$…' …"` в двойных кавычках: bash
  раскрывает `$2`/`$1`, хэш пишется битым, bcrypt кидает ValueError
  «Invalid salt» (14.12 — 500 на входе у «Орецкий Грех»). С тех пор
  `verify_password` ловит ValueError → «неверный пароль» + строка
  `[auth] битый password_hash` в логе.
- `app/api/auth.py` — register (is_approved=False → админам WS
  `new_pending_user`), login (403 до одобрения), approve/reject (админ),
  change-password. Reject удаляет ТОЛЬКО не-одобренных (гард: промах по
  id действующего юзера снёс бы его каскадом с сообщениями и архивом
  сезонов). Админство — только колонкой is_admin (руками в SQL).
- `app/api/users.py` — /me (MeOut: плоско + вложенно, бэккомпат токен),
  search, PATCH /me, аватар; **Steam**: POST/DELETE `/me/steam`,
  `/me/steam/refresh`. При привязке ДРУГОГО аккаунта строки DotaMatch юзера
  удаляются (не смешивать историю), linked_at сбрасывается. Гонка двойной
  привязки ловится unique-индексом → 400. `_broadcast_profile` — единый
  payload profile_updated (ник/аватар/статус/dota/comp), `_opendota_error` —
  перевод сетевых ошибок в честные 502 + лог `[steam-link]/[steam-refresh]`.
- `app/api/chats.py` — список (последнее сообщение, unread), dm/group
  (группы ≤7), members add/kick, PATCH чата (создатель: name/description/
  admin_ids/compendium_enabled → `chat_updated` без last_message!), leave/
  delete, messages (limit/before_id), search, файлы (+caption,
  media_group_id для мозаики): **лимит на файл — видео (`VIDEO_EXTS`
  mp4/mov/m4v/webm/mkv/3gp или content-type video/*) до MAX_FILE_SIZE_MB=50,
  остальное 10 МБ**; запись потоком кусками по 1 МБ, перебор → 400 «Файл
  больше N МБ» и файл удаляется. nginx на VPS должен пускать столько же
  (`client_max_body_size` ≥ 50m) — конфига в репо нет, при 413 смотреть
  туда. Пуш на файловое сообщение — с 18.09 (`_file_preview`: 🎤/🖼/🎬/📎
  + подпись), тот же троттлинг 15с/чат, что у текста (пачка фото = один
  пуш); раньше файлы пуш не слали вовсе.
  read-status, unread counts, online,
  stats, админ-чистка сообщений до даты. Caption с `/quest_card` режется.
- Пуш-данные message/call несут chat_name; для ЛС (chat.name=NULL) —
  имя отправителя/звонящего, иначе тап по пушу открывал чат «Чат».
  `peer_user_id` в ЛС = ОТПРАВИТЕЛЬ/звонящий/зовущий (собеседник ДЛЯ
  ПОЛУЧАТЕЛЯ пуша; chats.py файлы, ws/handler.py сообщения и звонки,
  dota.py, polls.py). До 22.09 три из четырёх мест брали «не
  отправителя» — то есть самого получателя, и деп-линк мобилки открывал
  ЛС «с самим собой» (шапка без аватарки, звонок себе).
  `message_read` бродкастится ВСЕМ сокетам чата (БЕЗ exclude_user!),
  включая другие устройства читателя — клиенты гасят по нему свой unread
  (кросс-девайс прочитанность: Sidebar на десктопе, useChats на мобилке).
  `exclude_user` в broadcast_to_chat вырезает ВСЕ сокеты юзера, а не
  только приславший — с ним кросс-рид молча не работал (2.3.8→2.3.9).
- `app/ws/manager.py` — ConnectionManager: мультисокеты на юзера,
  chat_users, active_calls + call_meta (для /call_record), broadcast_to_chat
  (_eid дедуп), send_to_user, дроп мёртвых сокетов. **Состав звонка — по
  user_id, но с привязкой к СОКЕТУ** (`call_sockets: chat → user → сокеты`,
  методы join_call/leave_call/end_call/drop_call_socket): mesh ключуется
  юзером, а вот выходить из звонка обязано УСТРОЙСТВО. Раньше чистка жила
  под `if fully_offline` — пока у юзера оставался хоть один сокет, умерший
  телефон висел в составе до конца звонка: на компе вечное «вы в звонке с
  другого устройства», и там же глохли входящие по этому чату (подавление
  «я уже в этом звонке» смотрит в тот же реестр). Теперь дисконнект любого
  сокета выводит юзера из звонков этого сокета и рассылает call_end +
  call_active (плюс адресный call_end своим же другим устройствам).
  Тест: scratchpad `test_call_roster.py` (TestClient, два сокета одного
  юзера, обрыв телефона).
- `app/ws/handler.py` — вход: ping, message (маркер `/quest_card` дропается —
  анти-спуф; счётчик grammar_errors по регэкспам), typing, dota_ready/
  dota_ready_request (эфемерный ready-лист карточки /dota_call, TTL 3ч),
  forward_message, reaction/remove_reaction, mark_read, video/screen/mute
  status, edit_message (тоже режет `/quest_card`), delete_message,
  poker_action/poker_request_state, call_signal/call_end (WebRTC-сигналинг
  через сервер, mesh P2P ≤7; по завершении пишется `/call_record kind|dur|
  n|initiator`). Мультиустройство звонков: первый сигнал юзера в звонке →
  его же сокетам летит `call_taken {chat_id}` (другие устройства гасят
  входящий и молчат до call_end); call_end рассылается чату БЕЗ сокетов
  отправителя + отдельным send_to_user самому отправителю (его другим
  устройствам); call_active бродкастится для ВСЕХ чатов (и ЛС — клиенты
  лечат mesh) при СМЕНЕ СОСТАВА (не на каждый кандидат — спам), ПОСЛЕ
  каждого call_end/дисконнекта/60с-таймаута (пустой список = звонок
  кончился) и СНИМКОМ каждому новому WS-подключению. `call_join {chat_id}`
  — вход в УЖЕ идущий звонок: сервер регистрирует участника (active
  перечитывается ПОСЛЕ db-await'ов — гонка с последним отбоем; повторный
  join уже участвующего юзера игнорируется — mesh по user_id; вход
  инициатора «ответом» не считается) и рассылает call_active, mesh
  дособирают клиенты tie-break'ом (меньший id офферит); join в МЁРТВЫЙ
  звонок → адресный пустой call_active (клиентский сторожок 12с добьёт
  повисший вход). Клиенты звонят ТОЛЬКО на signal.type=offer, подавление
  «я уже в этом звонке где-то» — по членству в call_active-реестре
  (самоочищается; НЕ отдельный набор — тот протухал навсегда), реестр
  сбрасывается на реконнекте (_ws_open) под свежий снимок; баннер гаснет
  по call_end только от СЕБЯ или от ЗВОНЯЩЕГО (выход третьего из группы
  звонилку не глушит) и по пустому call_active; входящий живёт 20с и
  гаснет ЛОКАЛЬНО (не decline). call_end с timeout:true = сервер закрыл
  звонок целиком — клиент сворачивает ВСЁ (иначе звонящий вечно «в
  звонке»). Таймер «не взяли за 60с» — модульная `_missed_call_timeout(
  chat_id, meta)` (`MISSED_CALL_SECONDS`), привязан к записи СВОЕГО звонка
  по identity (`call_meta[chat] is meta`), а не к «в чате есть звонок»:
  до 02.10 таймер первого звонка через минуту закрывал СЛЕДУЮЩИЙ
  неотвеченный звонок в том же чате (баг-репорт хозяина: его два звонка
  по 10–20с → таймеры прибили два встречных звонка друга через 3 и 10с,
  с карточкой «пропущен»; call_end при этом летит только участникам
  состава — хозяин, не ответивший ни одним сигналом, узнал о конце лишь
  по пустому call_active). Тест: scratchpad `test_call_timeout.py`. Исходящие: message,
  message_edited/deleted, reaction_*, user_online/offline, typing,
  new_chat, chat_updated/deleted, profile_updated, new_pending_user,
  dota_ready_update, poker_table_created/updated/removed, poker_state,
  call_signal/call_end/call_taken/call_active, dota_presence (смена
  состава + снимок на подключение).
- `app/push.py` — send_push бьёт в ОБА канала: Expo (native Android) и
  Web Push (`app/webpush.py`, PWA/айфоны — VAPID-ключи генерятся сами в
  uploads/vapid/, pywebpush в тредпуле, мёртвые подписки 404/410
  вычищаются; подписки в web_push_subscriptions, миграция 0006; ручки
  /api/users/web-push*). Троттлинг 15с/чат для обычных сообщений; /dota и
  рампага/фулл-стак — без троттлинга. **Сквозное гашение уведомлений**
  (просьба хозяина 03.10, 2.3.18): прочитал чат на одном устройстве —
  на остальных уведомление о сообщении пропадает. Живые устройства гасят
  САМИ по WS `message_read` своего юзера (он и так летит всем сокетам
  читателя): десктоп — `services/notify.ts` (реестр Notification по
  chat_id, `closeChatNotifications` из Main.tsx), мобилка —
  `services/notifications.ts` `dismissChatNotifications` (натив:
  `getPresentedNotificationsAsync` + `dismissNotificationAsync` по
  `data.chat_id`, тип `call` не трогаем; веб: `serviceWorker.ready →
  getNotifications()`), плюс `pruneReadNotifications` по `/chats/unread`
  в `useChats.doRefresh` (холодный старт, `_ws_open`) — снимает
  уведомления чатов, прочитанных пока приложения не было. Для PWA/айфона
  с ЗАКРЫТОЙ страницей — сервер: `push.send_read_sync` из `mark_read`
  шлёт ТИХИЙ Web Push `{type:"read", chat_id}` (title/body пустые), sw.js
  закрывает уведомления этого чата по `data.chat_id` и ничего не
  показывает (Chrome на тихий пуш может изредка нарисовать «сайт
  обновлён в фоне» — приняли). Чтобы не слать на каждый mark_read:
  `_note_pushed` в `send_push` помнит `(user, chat) → время` последнего
  пуша типа `message`, тихий пуш уходит один раз после него и не позже
  `READ_SYNC_WINDOW_SEC` (12ч). Expo data-only пуш для убитого
  нативного приложения НЕ шлём: без expo-task-manager (нативный модуль =
  новый APK) он не обрабатывается — уведомление там пропадёт при
  следующем запуске (прунинг). Тест: scratchpad `test_read_sync.py`
  (TestClient, два сокета).
- `app/apk_mirror.py` — зеркало Android APK: джоба (старт + каждые 30 мин)
  качает свежий `gandolachat.apk` из релиза mobile-latest в `uploads/apk/`
  (сравнение по updated_at в meta.json, .part + atomic rename, sync-httpx
  в тредпуле, IPv4). Закачка `_download_resumable`: докачка устойчива к
  обрывам (VPS — в ГЕРМАНИИ, хозяин уточнил 23.11; прежнее объяснение
  «VPS тоже в РФ, GitHub душат» было неверным, но закачка всё равно
  рвалась) — выходим сразу по счётчику байт (close не ждём!),
  обрывы докачиваем через Range, 12 попыток, read-таймаут 30с. `GET /apk`
  отдаёт файл с правильным mime; пока кэша нет — 302 на GitHub. QR в
  профиле десктопа смотрит СЮДА (грабли №12). Ручную заливку файла в
  `uploads/apk/` синк не затирает (обновит только скачав новый целиком).
  `GET /apk/info` — имя релиза/дата/размер из meta.json (404 пока зеркала
  нет): подпись под QR в профиле десктопа берёт ЕЁ, а не api.github.com
  с компа каждого человека (грабля №12 — у части людей строчка молча не
  появлялась). Плюс `version`/`build`, распарсенные из имени релиза
  «GandolaChat Android 0.8.0 (сборка 8)» (`_parse_release_name`; Actions
  называет релиз так — менять формат = сломать сравнение) — по `build`
  мобилка (`components/UpdateNagModal.tsx`) сравнивает свой
  `Constants.nativeBuildVersion` и просит обновиться: окно «Обнови меня до
  x.x.x» с кнопкой «Скачать APK» (→ `/apk`) раз в 3 захода (1-й, 4-й,
  7-й…; счётчик в secureStorage на каждую сборку зеркала свой; заход =
  холодный старт или возврат из фона после ≥2ч; пока не закрыто «Что
  нового» — молчит; в PWA не показывается). Запрос `/apk/info`, номер
  своей сборки и ссылка на `/apk` — в `services/updates.ts` (общие с
  экраном «Обновления» в профиле); найденная сборка через `noteApkInfo`
  зажигает бейдж у кнопки «Обновления» даже в заходы, когда окно молчит.
- `app/backups.py` — ночные дампы БД: 04:00 МСК `pg_dump -Fc` в
  ОТДЕЛЬНЫЙ том `backups:/app/backups` (НЕ uploads — тот публичен!),
  ротация 14 шт. **Офсайт**: при заданных BACKUP_WEBDAV_URL/USER/
  PASSWORD (compose из .env или server/.env) свежий дамп улетает PUT-ом
  на любой WebDAV + удалённая ротация KEEP через PROPFIND; httpx IPv4,
  ошибка выгрузки не роняет локальный бэкап. Приёмник — НЕроссийский
  (решение хозяина): Koofr app.koofr.net/dav/Koofr + app-пароль (логин —
  почта, папку создаёт MKCOL). pg_dump-16 в Dockerfile КОПИРУЕТСЯ из
  образа **postgres:16-bookworm** (multi-stage + ldd-сбор библиотек БЕЗ
  libc, обёртки с LD_LIBRARY_PATH в /usr/local/bin) — PGDG из РФ шаток, а
  главное плавающий python:3.12-slim уехал на trixie и bookworm-PGDG стал
  неразрешим (exit 100). ОБЕ стадии прибиты к bookworm и меняются только
  ПАРОЙ: плавающий `postgres:16` тоже уехал на trixie, и его pg_dump
  (glibc 2.41) молча падал на bookworm-базе (2.36) с «GLIBC_2.38 not
  found» — бэкапы не делались сутками, никто не знал. Страховки: `RUN
  pg_dump --version` в сборке (образ не соберётся с битым бинарником) и
  `backups.log_health()` в lifespan — печатает возраст свежего дампа в
  лог при старте («дампов нет» / «← СТАРЫЙ»).
  Достать: `docker compose cp
  server:/app/backups/<файл> ./`; восстановить: pg_restore --clean
  --if-exists -h db -U gandola -d gandolachat (затирает базу!).
  **Вложения — офсайт инкрементально** (18.09, `run_uploads_backup`,
  cron 01:20 UTC = 04:20 МСК, после дампа): каждый файл из
  `uploads/<каталог>/` (files, avatars, group_avatars, vapid; apk и
  compendium пропускаются) → `<BACKUP_WEBDAV_URL>/uploads/<каталог>/`;
  сверка по PROPFIND (имя+размер), удалённое НЕ удаляем (архив), файл
  читается целиком (≤50 МБ — chunked PUT не все WebDAV любят), после 5
  ошибок синк прекращается; состояние в `backups/uploads-sync.json`,
  `log_uploads_health()` при старте («ещё не синкались» / «← СТАРЫЙ»).
  Без BACKUP_WEBDAV_URL — no-op. Koofr бесплатный = 10 ГБ на дампы и
  вложения вместе — при 507/ошибках смотреть квоту. Восстановить:
  скачать `/uploads/*` с WebDAV в том uploads (тест: scratchpad
  `test_uploads_sync.py` со стабом WebDAV).
- `app/disk.py` — `log_health()` в lifespan: размер uploads (и отдельно
  вложений) + свободное место, пометка «МЕСТО КОНЧАЕТСЯ» при <2 GB —
  видео до 50 МБ на маленьком VPS, uploads никто не чистит; смотреть
  `docker compose logs server | grep disk` после деплоя.
- `app/api/bugreport.py` — **«Нашёл баг, отправить логи»** (просьба хозяина
  02.10): `POST /api/users/bug-report` JSON `{note, log, meta}` → файл
  `bugreport_<ник>_<время>.txt` (шапка: кто/когда/note/meta + хвост лога;
  лог режется до 1,5 МБ, note до 500) в `uploads/files/` → файловое
  сообщение ОТ ИМЕНИ репортёра в ЛС каждому получателю. **Получатели —
  env `BUG_REPORT_TO`** (`_recipients`: ники и/или числовые id через
  запятую; ник сравнивается через `_norm` — без регистра, пробелов,
  подчёркиваний и дефисов, «Papa Gandola» = «papa_gandola»; **только
  одобренные АДМИНЫ** — условие «ник И роль админ» поставил хозяин
  02.10: чужой «papa_gandola», одобренный вторым админом, иначе получал
  бы репорты; фильтр в Python по списку админов; пусто = все одобренные
  админы; никто из списка не админ — лог `[bugreport] … никто не найден`
  и фолбэк на всех админов, чтобы опечатка не глотала репорты). Просьба
  хозяина 02.10: админов два, репорты нужны
  только ему, ник — **«Papa Gandola»**: зашит ДЕФОЛТОМ в
  docker-compose.yml как `${BUG_REPORT_TO-Papa Gandola}` (без двоеточия:
  строка в `.env` переопределяет, ПУСТАЯ строка = всем админам; в
  `.env` ничего писать не надо), пример в `.env.example`. Переменная
  применяется только через `docker compose up -d server` (restart env не
  перечитывает). ЛС — общая `chats.get_or_create_dm` (та же, что у POST
  /dm: поиск по составу, join_chat обоим, new_chat второй стороне),
  репортёру при новом чате тоже летит new_chat — десктоп добавляет чаты в
  сайдбар ТОЛЬКО по нему (ревью 02.10); получатель сам себе — в свои
  Заметки + пуш получателю без троттлинга (peer_user_id = репортёр);
  WS-пейлоад — `_message_out`.
  Текст чистится от одиноких суррогатов (`_clean` → «?»: клиенты режут
  строки по UTF-16, половинка эмодзи роняла бы запись файла и Postgres).
  Ничего выкачивать не надо: хозяин скачивает файл из чата и
  пересылает Клоду. Клиенты: буфер консоли + необработанных ошибок
  (десктоп `services/logbuffer.ts`, ставится первым в index.tsx; мобилка
  `services/logBuffer.ts` + ErrorUtils, ставится в App.tsx на уровне
  модуля; кольцо 1200 строк, `bugReportMeta()` — версия/платформа/UA;
  `logEvent` зовут ws.ts (open/close/error, каждый тип входящего и
  исходящего события кроме ping/pong/typing, с chat/user/signal.type, без
  тел) и перехватчик ошибок axios в api.ts (метод, путь, статус, detail) —
  без этого в репорте было бы пусто: приложения почти не пишут в консоль),
  кнопка: десктоп — секция «НАШЁЛ БАГ» в СВОЁМ профиле (ProfilePage
  `BugReportSection`, textarea + «ОТПРАВИТЬ ЛОГИ»), мобилка — строка
  «Нашёл баг» в MyProfileScreen под «Обновления» → `components/
  BugReportModal.tsx`. Тест: scratchpad `test_batch2_api.py`.
- `app/ai.py` — **бот с нейросетью «b-AI-darka»** (просьба хозяина 23.11
  «подключить чат с ИИ бесплатным»; ответы на AskUserQuestion: ЛС + `/ai`
  в группах + реплай на бота; характер — с 23.11 вечера «дружеский
  стёб, но по делу»: мат редко, без унижения, на серьёзный вопрос без
  шуток (хозяин после первого дня: «чуть менее токсичным»; изначально
  была «жёсткая прожарка»; `BOT_STATUS`/`BOT_ABOUT` синкаются в профиль
  бота при каждом старте — правка текста доезжает деплоем, приветствие
  уже разослано и не меняется). **Характер правит хозяин сам** (его «давай»
  23.11): промпт собран из `PROMPT_INTRO` + характер + `PROMPT_FORMAT` +
  `PROMPT_FACTS` (`system_prompt()`); характер — из файла
  `AI_PROMPT_FILE` (compose: `/app/config/ai_prompt.txt` = `config/
  ai_prompt.txt` рядом с compose, каталог `./config` примонтирован `:ro`;
  в репо только `config/ai_prompt.example.txt` с инструкцией и дефолтом,
  остальное в `config/` gitignored), `character_text()` читает его на
  КАЖДЫЙ вопрос с кэшем по mtime — правка без пересборки и перезапуска;
  строки с `#` — комментарии, пустой/нет файла → `DEFAULT_CHARACTER` из
  кода; `{name}` подставляется replace-ом (в тексте хозяина любые скобки).
  Шапка/формат/факты с запретом раскрывать провайдера — ВСЕГДА из кода.
  Тест: scratchpad `test_ai_prompt_file.py` (11);
  в группе видит последние 20 сообщений; имя b-AI-darka). Провайдер —
  Google Gemini (бесплатный тариф AI Studio; VPS в Германии, API
  напрямую), ключ `AI_API_KEY` в `.env` (compose прокидывает `AI_API_KEY`,
  `AI_MODEL`=gemini-3.5-flash (23.11 на проде 2.5-flash дал 404 при живом каталоге — проверять curl-ом generateContent, а не списком моделей), `AI_BOT_NAME`, `AI_DAILY_LIMIT`=60; в
  config ещё `AI_CONTEXT_MESSAGES`=30, `AI_PROVIDER`). Бот — обычный
  `users.is_bot=True` (миграция 0017), заводится при старте
  (`ensure_bot_user`: по is_bot, смена имени переименовывает, аватар «AI»
  рисует pillow в uploads/avatars/ai_bot.png), каждому одобренному открывает
  ЛС и ОДИН раз здоровается (`greet_everyone`, идемпотентно: ЛС с
  сообщениями пропускает). Хук `on_user_message` из `handle_message`
  ПОСЛЕ бродкаста → `asyncio.create_task(_respond)` со СВОЕЙ сессией (WS
  не ждёт). ЛС с ботом: история `AI_CONTEXT_MESSAGES` как чередование
  user/model (соседние роли склеиваются, Gemini хочет чередование); группа:
  `/ai текст` (пустой → подсказка без вызова) или реплай на сообщение
  бота, контекст — 20 сообщений одним ходом «ник: текст», маркеры `/…` и
  файлы пропускаются, ответ — реплаем на вопрос. Лимит в сутки МСК на
  человека в памяти (`_take_quota`), лок на чат, `typing` от бота на время
  генерации. Gemini REST `v1beta/models/{m}:generateContent` с
  `x-goog-api-key`, `system_instruction`, `safetySettings` BLOCK_NONE,
  `thinkingConfig` через `_thinking_config(model)`: 2.5 — `thinkingBudget
  0`, 3.x — `thinkingLevel low` (0 там не принимается), прочие — без;
  400 на запрос с thinkingConfig → модель в `_plain_models` и тот же
  запрос ещё раз без него (`thoughtsTokenCount` в логе, части
  `thought: true` в текст не идут). **`REPLY_MAX_TOKENS`=2500 — потолок
  ОБЩИЙ с размышлениями**: с 800 модель думала на несколько сотен и
  обрывала текст на полуслове (хозяин 26.11 «часто не дописывает»);
  `finishReason MAX_TOKENS` → к тексту дописывается « …». **Цепочка моделей** (`model_chain()` = `AI_MODEL` +
  `AI_MODEL_FALLBACK` через запятую, дефолт 3.5-flash-lite,
  3.1-flash-lite; раскатка 23.11: бесплатный тариф в час пик отвечает
  503 «high demand», три подряд, а 429 там на КАЖДУЮ модель свой): 503/
  5xx/сеть → паузы `RETRY_PAUSES` (2с, 4с) и повтор на той же, потом
  следующая; 429 → сразу следующая; 404/400 → следующая без повтора;
  фильтр → сразу «filter»; никто не ответил: все 429 → «quota», иначе
  «down». Сырой POST — `_post(model, body)`, тест цепочки без БД —
  scratchpad `test_ai_chain.py` (15). Ошибки
  (429/квота, блок фильтром = нет candidates или пустой text, HTTP, сеть)
  — одна из ЗАГОТОВЛЕННЫХ реплик в характере, рандомно (`QUOTA_LINES`/
  `DOWN_LINES`/`FILTER_LINES`/`LIMIT_LINES`, `pick()` с `{asker}` —
  просьба хозяина 23.11 «если лимиты кончатся или резко станет
  недоступен — захардкодим несколько сообщений»), настоящая причина —
  только в лог `[ai]` (404 = протух id модели → AI_MODEL); нет ключа —
  явная строка про AI_API_KEY. Молчать нельзя. **Google/Gemini в текстах
  бота НЕ упоминать** (хозяин 23.11: «пусть ребята не знают, что это он»):
  реплики про «сервер»/«хозяина»/«цензора», приветствие про «арендованные
  мозги», `about` бота — «собственная нейросеть хозяина», а SYSTEM_PROMPT
  запрещает раскрывать модель/компанию даже под давлением (легенда —
  «собственная разработка хозяина из говна и палок»).
  Документацию Gemini из контейнера не достать (ai.google.dev закрыт
  прокси; создал окружение «gandolachat» с ai.google.dev и
  generativelanguage.googleapis.com — работает только в НОВОЙ сессии на
  нём) — форма запроса по памяти, `AI_MODEL` вынесен в env, чтобы сменить
  без релиза, если id модели протух (хозяин увидит «ошибка 404» ответом
  бота и в логах). Бесплатный тариф Google может учиться на запросах —
  сказано в приветствии. Тест: scratchpad `test_ai_bot.py` (28 проверок,
  Gemini подменён; квота в тесте 4). Клиенты НЕ менялись: бот — обычный
  юзер, `UserOut.is_bot` отдаётся на будущее (🤖, скрыть «позвонить»).
- `app/mentions.py` — **упоминания «@ мне»** (пакет дизайнера 15.12,
  хозяин 17.12 «давай упоминания»; десктоп 3.1.3, мобилка CHANGELOG_ID
  2026-12-17, миграция 0019 `messages.mention_ids` JSONB + GIN).
  `extract_mentions(content, members, sender, reply_to_sender)`: `@ник`
  участников чата (ники С ПРОБЕЛАМИ — матчим по списку участников, длинные
  раньше коротких, регистр не важен, `mail@gandola.ru` не ловится),
  `@все|всем|all|everyone|here` — все кроме автора, ответ на чужое
  сообщение = упоминание его автора (макет: «упоминания + ответы мне» в
  одном счётчике); автор себя не упоминает. Считается в `handle_message`
  (WS), подписи файла (`/files`) и ПЕРЕсчитывается в `handle_edit_message`;
  бот (ai.py), пересылка и серверные карточки упоминаний не ставят.
  `MessageOut.mentions: list[int]` (из колонки, свойство `Message.mentions`)
  — в истории, WS `message` и `message_edited`. `GET /api/chats/mentions/
  counts` → `{chat_id: n}` непрочитанных упоминаний (id > last_read из
  read_receipts, не свои, `mention_ids @> [me]`) — сбрасывается обычным
  mark_read. **Пуш упомянутым — всегда**: мимо троттлинга 15с/чат, заголовок
  `@ ник · чат`, в data `mention: true` — мобилка по нему пробивает мьют
  (`notifications.ts`), остальным участникам пуш как раньше (без
  упомянутых). Клиенты: десктоп — `useSidebarData.mentions` (снимок +
  инкремент по WS `message` с `mentions ∋ me`, сброс по своему
  `message_read` и при открытии чата), классика — бейдж «@» у счётчика,
  v2 — чип «@ мне» (фильтр) + пилл «@» в строке; `useChatLogic`:
  упоминание пробивает мьют чата (звук + уведомление с «@ ник»),
  `mentionsMe(msg)` → класс `msg-mentions-me` (фон + полоса слева, обе
  переписки), `FormattedText mentionNames` — `@ник` акцентом (`.mention`);
  **автодополнение** — `@` + префикс в contenteditable → `MentionPopup`
  (участники + «все»), стрелки/Enter/Tab/Esc через `handleMentionKey`
  ПЕРВЫМ в onKeyDown обоих композеров (Esc при открытой подсказке не
  закрывает чат), вставка `insertMention` заменяет «@префикс» через
  execCommand. Мобилка: `useChats.mentions` → `ChatRow.mentioned` (бейдж
  «@», a11y «Тебя упомянули»), `Bubble highlight/mentionNames`,
  `ChatScreen` грузит участников (`chatApi.list`) — чипы «Упомянуть N»
  над полем ввода при `@префикс` в конце черновика; кнопка отправки
  получила a11y «Отправить». Проверка: scratchpad `test_mentions.py`
  (22: разбор, WS-пейлоад, счётчики, mark_read, правка, @все, файл),
  `pw/mentions.js <uiA> <uiB>` (подсказка, вставка, бейдж/чип, подсветка,
  сброс, @все, Esc), `pw/pwa_mentions.js` (PWA ↔ десктоп).
- `app/markers.py` — **маркер → текст** (баг хозяина 18.12: ответ на
  карточку Гандолиума и её пересылка показывали сырой JSON — в цитате и в
  `[Переслано от …]\n…` маркер стоит не в начале строки, карточка не
  рисуется). `marker_preview(content, detailed)` — зеркало клиентского
  `markerPreview` (`/quest_card`, `/poll`, `/dota_call`, `/reminder`,
  `/poker_table`, `/call_record`), `detailed` добавляет задания и газ
  («💀 Прожарка: ник: «Жесть» -25 ⛽»); `humanize` = перевод или текст
  как есть. Зовётся в `reply_to_content` (ws/handler новое сообщение,
  chats.py `_message_out`) и в `forward_message` (detailed). Клиенты
  (десктоп 3.1.4 оба чата, мобилка) вдобавок переводят цитату и превью
  пересылки сами через `markerPreview` — страховка от старого сервера.
  Тест: scratchpad `test_forward_card.py` (10).
- `app/circles.py` — **«Кружки»** (видеосообщения как в Telegram; хозяин
  22.12 «на сколько реально?» → «давай 21 день живёт»; десктоп 3.1.6,
  мобилка CHANGELOG_ID 2026-12-22, сервер без миграций). Кружок — обычное
  файловое сообщение с именем `circle_<ts>.mp4` (натив, expo-camera) или
  `.webm` (PWA/десктоп, MediaRecorder); клиенты узнают по имени
  (`isCircleName`). Файлы — в ОТДЕЛЬНОМ `uploads/circles/` (в `files/` имя
  uuid, кружок от видео не отличить), `upload_file` раскладывает по имени;
  каталог НЕ уходит в офсайт (`backups.UPLOADS_SKIP_DIRS`) и считается
  отдельно в `disk.log_health`. **Срок жизни файла `CIRCLE_TTL_DAYS`=21**
  (config): джоба `cleanup_expired_circles` (раз в 6 ч + через 90 с после
  старта) удаляет по mtime, БЕЗ обращения к БД; само сообщение вечное
  (грабля №5) — `MessageOut.file_expired` (stat по пути, только у кружков)
  и клиенты рисуют плитку «Всё куку» (картинка хозяина,
  `mobile/assets/circle-dead.webp` = `client/src/renderer/assets/
  circle-dead.webp`, 55 КБ, квадрат со скруглением — в круг текст не
  влезает). Превью «🎬 Кружок» — `_file_preview` (пуш), `markers.ts`,
  `useChats.filePreview`. Клиенты: десктоп `components/CircleMessage.tsx`
  (круг 200, клик = play/pause, ободок прогресса SVG, одно играет разом,
  `data-circle=idle|playing|expired` для тестов) + `CircleRecorder.tsx`
  (оверлей: круглое превью с вебки — камера/микрофон из `gandola-devices`,
  MediaRecorder webm 480p ~600 кбит/с, `CIRCLE_MAX_SEC`=30, Esc —
  отмена capture-слушателем, чтобы Main не закрыл чат; кнопка `circle-video`
  (камера в круге, иконка в обоих наборах — хозяин 22.12 «в стиле чата, а
  не 📹») «Кружок» рядом со скрепкой в классике и в строке под полем в v2;
  `useChatLogic.showCircle` + `sendFile`); мобилка
  `components/CircleMessage.tsx` (expo-video монтируется ТОЛЬКО на время
  проигрывания, `surfaceType="textureView"`, один на ленту; на вебе
  `play()` из setup до монтирования теряется — дожимаем в useEffect),
  `CircleRecorder.tsx` (Modal) + `CircleCamera.tsx` (натив: CameraView
  front/video/480p, `recordAsync({maxDuration})` резолвится по stop ИЛИ по
  лимиту — результат колбэком; разрешения камера+микрофон) /
  `CircleCamera.web.tsx` (getUserMedia + MediaRecorder, `<video>` через
  React.createElement как в webrtc-стабе); **превью на нативе — CameraX
  PreviewView = SurfaceView, скруглением родителя не режется → круг
  МАСКОЙ (SVG evenodd цвета фона поверх квадрата)**; кнопка `circle-video` перед 🎤
  в классике (единственная линейная иконка среди эмодзи-кнопок классики),
  `Btn circle-video` «Кружок» в `V2Composer` (`onCircle`); во время
  звонка не записать (`call.inCall` → строка ошибки микрофона).
  **Основная камера** (хозяин 22.12 «чтобы можно было включать основную»):
  кнопка `flip` справа от записи в `CircleRecorder` → проп `facing`
  (`front|back`) у `CircleCamera` (натив — `facing` у CameraView, веб —
  `facingMode user|environment`, поток берётся заново по смене, превью
  зеркалится только у фронталки); на время записи заблокирована.
  **Кружок без пузыря** (хозяин 22.12 «без обводки квадратной как
  сообщение»): кружок без подписи рисуется голым, как в Telegram — проп
  `bare` у мобильных `Bubble`/`V2Bubble` (прозрачно, без рамки/отступов,
  время приглушённым цветом), на десктопе — `isCircleName && !content` →
  прозрачный пузырь без рамки в ChatArea (3.1.7) и `bareCircle` в
  V2ChatArea; с подписью — обычный пузырь. Проверка: scratchpad
  `pw/circles_bare.js` (9: переключатель на PWA, не зеркалит основную,
  заблокирован в записи, прозрачные пузыри в классике и v2 десктопа).
  **Плеер кружка на мобилке (CHANGELOG 2026-12-23, хозяин 22.12: «остановить»,
  «увеличивается как в телеге», «ушёл по чату/во вкладку — всё равно
  виден», «смена камеры не работает»)**: ОДИН плеер на приложение в
  `services/circlePlayback.ts` (`createVideoPlayer` вне компонентов; стор на
  `useSyncExternalStore`: id/chatId/player/paused/progress/time, `inView`,
  `focusedChat`, `viewport`, `scrollTick`; `playCircle`/`toggleCircle`/
  `stopCircle`, `isCircleFloating`). `CircleMessage` рисует VideoView,
  только пока кружок виден в ленте (меряет себя `measureInWindow` на каждый
  `noteCircleScroll` ScrollView ChatScreen по окну ленты из `onLayout`) и
  чат в фокусе (`useIsFocused` → `setChatFocused`); иначе его показывает
  `components/CircleFloat.tsx` (App.tsx над навигатором, правый верхний
  угол 104 px, тап — пауза, × — стоп). Одновременно смонтирован ровно один
  VideoView — оба читают один `floating` из стора. Тап по играющему —
  пауза/продолжить (VideoView `pointerEvents="none"`, иначе PlayerView
  глотал тапы — «нельзя остановить»); на время игры круг растёт 200 →
  `CIRCLE_BIG` 280 (≤78% ширины) через LayoutAnimation. **Веб-ловушки
  expo-video** (`CircleVideo`): каждый VideoView — свой `<video>`;
  удалённый из DOM старый элемент асинхронно шлёт `pause`, которую
  expo-video транслирует на новый, а таймер timeUpdate тут же присылает
  «0» нового элемента — поэтому позиция берётся СНИМКОМ при первом
  рендере и ставится вместе с play() через 150 мс (натив — следующий тик).
  У webm из MediaRecorder duration = Infinity — ободок на PWA не движется
  (натив mp4 — движется). Голосовое глушит кружок и наоборот, запись
  кружка — тоже.
  **Постер кружка** (хозяин 22.12 «чтобы превью не было чёрным»; десктоп
  3.1.8): сервер при загрузке делает `<uuid>.jpg` рядом с видео
  (`circles.make_poster_sync`: PyAV `av==18.1.1` — ffmpeg внутри колеса,
  apt не нужен; третий кадр — первый у MediaRecorder бывает пустым;
  `frame.rotation` из display matrix (mp4 с телефона пишется «лёжа»),
  квадрат по центру `POSTER_SIZE`=320, JPEG q80 через `.part` + replace),
  `MessageOut.poster_url` — если jpg на диске; `backfill_posters` через
  120 с после старта догоняет старые; `cleanup_expired_circles_sync`
  удаляет jpg вместе с видео; битое видео — лог и без постера. Мобилка
  `CircleMessage poster` — `Image` под ▶ в idle и в «играет сверху»,
  десктоп — атрибут `poster` у `<video>` (preload=metadata кадр не даёт).
  Тест: `test_circles.py` (+7: poster_url, jpeg, отдача, фейковый mp4 без
  постера, backfill, удаление вместе с видео), `pw/circle_poster.js` (6:
  PWA img 320², не чёрный, poster у video в классике и v2 десктопа).
  **Смена камеры на нативе**: `key={facing}` на
  `CircleCamera` (смена facing у живой CameraView в режиме видео не
  срабатывала), `ready` сбрасывается до нового onCameraReady, при открытии
  шторки — снова фронталка. Тест: scratchpad `pw/circle_float.js
  classic|v2` (16: пауза/продолжить, рост 200→280, плавающий при скролле и
  во вкладке Гандолиум с продолжением позиции, одно видео разом, ×). Попутно
  **PWA-загрузка файлов починена**: браузерный FormData RN-часть
  `{uri,name,type}` превращал в строку — `uploadFileImpl` на вебе кладёт
  Blob (переданный `file.blob` или `fetch(uri).blob()`), заодно ожили
  фото/голосовые из PWA. На телефоне не проверялось (headless без H.264 и
  без CameraX) — первый кружок с Android смотреть глазами: поворот
  mp4 по метаданным на десктопе и маска превью. Тест: scratchpad
  `test_circles.py` (19: каталог, превью, флаг, джоба по mtime, 404),
  `pw/circles.js` (24: PWA пишет с фейковой камеры → десктоп видит и
  играет (videoWidth 480), десктоп пишет → PWA играет, старение +
  джоба → плитки в классике и v2 обоих клиентов, превью в сайдбаре).
- `app/notes.py` — «Заметки»: личный чат (Chat.is_notes=True, один участник,
  лениво через GET /api/chats/notes) + напоминания (таблица reminders,
  миграция 0007): POST/GET/DELETE /api/notes/reminders, карточка
  `/reminder {json}` в Заметках (клиенты рендерят её ТОЛЬКО в is_notes-чате
  — анти-спуф), джоба раз в 30с: срок → «⏰ текст» в Заметки + пометка
  карточки fired + Web Push. Expo-пуш НЕ шлём: нативный андроид планирует
  ЛОКАЛЬНОЕ уведомление сам (mobile/services/reminders.ts — работает без
  интернета; ресинк списка после логина покрывает другие устройства).
- Покер: `poker_engine.py` (колода, оценка 7→5), `poker_game.py`
  (síт-энд-гоу: блайнды растут по времени, сайд-поты, шоудаун, GameStore —
  **in-memory**, рестарт сервера убивает раздачу), `api/poker.py` (столы в
  БД, join/leave/start/close; после commit — перечитка с
  `populate_existing=True`, см. грабли №1). **Все мутирующие ручки читают
  стол через `_locked_table()` = `SELECT … FOR UPDATE`** (места — отдельным
  selectin, на них замок не нужен): без него ловили join × start (место
  после снапшота игры — энтри терялся навсегда), join × join (lost update
  котла), дабл-тап «Сесть» (два места, двойное списание), close × финал
  (котёл поверх возврата). Замок держится до commit — не делать под ним
  долгих внешних await'ов. Плюс ремень: `uq_poker_seat_user`
  (миграция 0015, дедуп перед созданием) — второй INSERT места →
  IntegrityError → 400, списание откатывается той же транзакцией.
  `_finish_tournament` тоже берёт FOR UPDATE и выходит без выплаты, если
  стола уже нет или `game_store.get(id) is not g` (закрыли/снесли во время
  последней раздачи); место, которого нет в игре, получает gas_paid назад;
  после коммита шлёт `poker_table_updated` со status=finished — клиенты
  гейтят «Сыграть ещё»/«Закрыть» по нему (и по `liveGame.finished` как
  фолбэк). Рост блайндов: ×1,5 с округлением к шагу по порядку величины
  текущего SB (`blind_step`: 10→5, 100→50, 1000→500), BB всегда 2×SB —
  жёсткие +50/+100 при SB=10 давали 10/20 → 60/120. Джоба `close_stale_tables`
  (раз в 30 мин) сносит столы старше 6ч — лобби по created_at, играющие
  от started_at (лобби собрали в обед, сели вечером — резать нельзя),
  finished не трогает — с `poker_table_removed` в чат (оба клиента его
  обрабатывают); «за газ» и не доиграно — сперва возврат gas_paid.
  **«Встать» посреди турнира** (22.09; до этого сервер лишь ставил
  is_active=False, движок держал игрока в раздачах, клиенты рисовали его
  за столом — «встать не работает»): `poker_game.leave_game` — сдался:
  в живой раздаче фолд (свой ход → `_advance`, чужой → только пометка,
  очередь за чужой ход двигать нельзя), стек 0, `g.left` (нет докупки —
  `can_reenter`, `public_view` отдаёт `left`), энтри «за газ» остаётся в
  котле как при вылете; `leave_table` в живой раздаче зовёт
  `ws.handler.broadcast_and_continue` (общий хвост с handle_poker_action:
  состояние всем, фаст-форвард, конец раздачи → стеки/следующая/финал —
  если после фолда остался один, турнир закрывается тут же), между
  раздачами только рассылает состояние — таймер следующей раздачи сам
  увидит стек 0, а `start_hand`, объявив финал, доводит его через
  `_finish_tournament` (правка в `_next`). Ремни: `g.finalized_hand_no` —
  `_finish_hand_and_maybe_next` доводит раздачу один раз (обычный поток ×
  фаст-форвард × «встать» ставили бы второй таймер = двойная сдача),
  `g.fast_forwarding` — один `_ff` на раздачу. Клиенты (оба): место с
  `is_active=false` / игрок с `left` — пустой слот, «Встать»/панель
  действий по активному месту, счётчик игроков без вставших. Тест:
  scratchpad `test_poker_leave.py` (TestClient, выход не в свой ход /
  в свой ход при двух и при трёх).
  **Настройки стола** (миграция 0013): создатель задаёт при создании и
  правит в лобби (PATCH /settings): стек, малый блайнд (большой = 2×),
  интервал роста, мест; `_apply_settings` валидирует (стек ≥ 5 BB и т.д.).
  Дефолты колонок применяются только при INSERT — свежему PokerTable поля
  заполняются явно перед `_apply_settings`. **Режим «за газ»**
  (`mode=gas`, `entry_gas`, `max_reentries`, `reentry_until_level`,
  `gas_pot`; у сидящего `gas_paid`/`reentries`): энтри списывается при
  посадке атомарно из профиля ТЕКУЩЕГО сезона (`bets.try_debit`, как
  эскроу ставок; не хватило — 400 и мимо), выход из лобби возвращает,
  смена режима/цены при ЛЮБЫХ сидящих — 400 (гард «только заплатившие»
  пускал chips→gas при сидящих бесплатниках — они играли бы за котёл
  даром; клиентский lockMoney = seats.length > 0). `max_seats` нельзя ужать
  ниже занятого seat_index (клиенты рисуют слоты 0..max_seats-1). Докупка POST /reentry:
  `poker_game.can_reenter` (вылетел, blind_level < окна, лимит) → списание
  → `reenter` (стартовый стек, в текущую раздачу не входит — start_hand
  сдаёт по stack>0); после списания перепроверка `g.finished` (гонка со
  сторожем → 409 + возврат). **Пауза докупки** (`REENTRY_GRACE_SECONDS`=30
  в ws/handler): фишки остались у одного, но есть `reentry_candidates` →
  турнир НЕ закрываем, `g.reentry_open_until`, `_grace_watch` ждёт
  дедлайн; докупка через API зовёт `resume_after_reentry` — продолжаем
  сразу. Без кандидатов (лимит/окно) — `_finish_tournament` сразу: котёл
  победителю `bets._credit` в текущий сезон + текст в чат
  (`post_chat_text`) + profile_updated. Закрытие/автозакрытие до финала
  возвращает всем gas_paid. **«Сыграть ещё»** POST /restart (создатель,
  finished): НОВЫЙ стол с теми же настройками и людьми (энтри заново;
  кому не хватило — пропущен, в чат строка), старый удаляется
  (`poker_table_removed` летит РАНЬШЕ ответа — клиенты ставят ответ
  поверх, не мержат). **История раздач** — в памяти GameState
  (`hand_log` → `history`, кэп 200): start_hand открывает запись (стеки на
  входе, блайнды), `_log_action` пишет `to` (сколько всего в круге),
  `_log_street` по улицам, `_finalize_log` из `_showdown`/
  `_award_uncalled_pot` (карты — только вскрытые); GET /history отдаёт
  свежие сверху + names; `history_len` в public_view — клиент с открытой
  панелью рефетчит по нему. Тесты: scratchpad `test_poker_gas.py`
  (вылет моделируется стеком 0 + `_finalize_log`, как настоящий шоудаун).
  Клиенты: форма настроек с пресетами (Быстрый/Обычный/Марафон), «⛽ За
  газ» с полями, % банка у рейза (рейз ДО current_bet + pct×(банк после
  колла), шаг 10), кнопки Докупиться/История/Сыграть ещё, баннеры паузы
  и финала, панель истории (десктоп — под шапкой, мобилка — Modal).
- `app/api/dota.py` — POST /call: сообщение `/dota_call` + пуш всем.
- `app/api/polls.py` — **опросы + закрепы** (миграция 0012: polls,
  poll_options, poll_votes, pinned_messages). Опрос: носитель — сообщение
  `/poll {id}`, создаётся ТОЛЬКО сервером в одной транзакции с опросом
  (спуф руками бесполезен: клиент сверяет poll.chat_id с чатом, иначе
  текст); POST /chats/{id}/polls (2..12 вариантов, дедуп, пуш как у
  сообщения с уважением троттлинга), GET /polls/{id}, /vote (ТОГГЛ:
  повторный клик снимает, одиночный выбор переезжает), /options
  (**дописывание своих вариантов — требование хозяина**; allow_add,
  дедуп, автор виден у дописанных), /close (автор или админ чата).
  WS `poll_updated` шлёт ПОЛНЫЙ PollOut; mine клиенты считают САМИ из
  options[].voter_ids (бродкаст с mine=false затирал галочку на втором
  девайсе, и клик там РАЗВОРАЧИВАЛ действие). Опрос в «канале»
  (allow_all_write=False) создаёт только создатель. vote/options/close —
  под with_for_update(Poll) + IntegrityError-ремень (гонки дабл-клика и
  двойного голоса в одиночном). close в ЛС — только автор (создатель
  ЛС-чата не «админ»). Пуш ЛС-опроса несёт peer_user_id (деп-линк).
  handle_delete_message при удалении закреплённого шлёт chat_pins.
  Закрепы: до 20 на чат, права в группе — создатель+admin_ids, в ЛС —
  оба (МОБИЛКА прав не знает — шлёт всегда, 403 показывает алертом);
  GET/POST /chats/{id}/pin(s), DELETE /pin/{mid}; WS `chat_pins` со всем
  списком. Клиенты: плашка над лентой (последний закреп, десктоп —
  выпадашка «ещё N», клик = скролл к сообщению), пункт в меню сообщения,
  кнопка 📊 в композере (десктоп) / «Опрос» в шторке скрепки (мобилка),
  карточка с прогресс-барами и «➕ Свой вариант».
- `app/steam_presence.py` — «🎮 в Доте сейчас»: джоба раз в 2 мин,
  GetPlayerSummaries батчами по 100 (IPv4-клиент opendota, грабля №3),
  in-memory набор, WS `dota_presence {playing}` при СМЕНЕ состава +
  снимок каждому новому сокету. Невидимка: users.dota_presence_visible
  (дефолт true, тумблер в профиле; PATCH /me гасит значок сразу через
  drop_user; перед публикацией опроса состав пересекается с актуальным
  visible-набором — гонка тумблера с летящим опросом). Ошибка Steam —
  состав НЕ трогаем (не мигать). Без STEAM_API_KEY джоба спит.
  ВТОРОЙ ИСТОЧНИК: десктоп детектит процесс dota2.exe (Electron main,
  tasklist раз в 30с, только win32) и шлёт WS dota_client_presence с
  хартбитом 60с — сервер держит отметку с TTL 180с (_client_until) и
  мержит со Steam-набором; работает при СТИМ-невидимке, наша невидимка
  уважается (проверка на set + drop_user чистит оба источника; prune
  протухших — в начале poll_presence, живёт и без STEAM_API_KEY).
  КЛИЕНТЫ: хендлер dota_presence перевешивается initPresence()/
  initDotaPresence() при каждом коннекте — логаут стирает ВСЕ
  WS-хендлеры (тот же класс бага, что чинили в webrtc.init); десктоп
  переотправляет клиентскую отметку на _ws_open.

### Гандолиум (компендиум) — `app/compendium/`

- **Смысл**: сезон = календарный месяц по МСК (UTC+3 фикс). Только ranked
  (lobby_type=7), только катки после dota_linked_at. Газ ⛽ → уровень —
  **по шкале сезона** (`engine.level_for_gas(gas, season)`): до
  `NEW_CURVE_FROM="2026-10"` линейка gas//100+1 без потолка (так люди её
  видели, снапшоты сентября не переписываем), с октября-2026 кривая
  `gas_for_level(n) = 5·(n−1)·(n+10)` (2-й за 60, каждый следующий на 10
  дороже: 12-й 1210, 20-й 2850, 25-й 4200, 30-й 5800) с потолком
  `LEVEL_CAP=30`; `level_progress` на потолке отдаёт (1,1) — клиенты пишут
  «МАКС». Просьба хозяина 30.09: топ сентября 3960/2595/2200 ⛽, «почти
  половина дошла до максимума за неделю». Карточки постятся в групповые
  чаты с `compendium_enabled`.
- `quests.py` — все **108** живых заданий (130 строк с retired): daily (пул 27, ротация **5/день**,
  `DAILY_ACTIVE`), weekly (22, **7/нед**, `WEEKLY_ACTIVE`, сброс Пн),
  season (15: 14 марафонов с progress + разовые с check — s40 и d82),
  team (8), anti (16), secret (20, в UI скрыты до выполнения). `repeat`: period/match/day/week → period_key;
  уникальность `(user, quest, period_key)` в БД. **Ключ недели
  (`engine.week_key_of`) — С СЕЗОНОМ: «2026-10-W40»**: неделя на стыке
  месяцев (28.09–04.10) в новом сезоне начинается заново — по чистому
  ISO-ключу «2026-W40» сентябрьские недельные висели «выполненными» в
  октябре и не давали закрыть их снова, а `week_rows` мешал сентябрьские
  катки в октябрьский «за неделю» (заметил хозяин 01.10). Старые строки со
  старым форматом ключа новым не мешают; `weekly_roast` считает ключ той
  же функцией от понедельника прошлой недели. Титулы у громких (Рампага,
  Безупречный, Фулл-стак, Доминатор, Восходящий, Кальянщик, Некромант,
  Виверна, Тыквенный король + позорные a49/a50/a53/a56/a58/Жесть/Ливер/
  Тильт). Детекция ролей: саппорт = 5+ вардов (📼), кор = 120+ ластхитов.
  Ротации детерминированы сидом от даты — рестарт не меняет. **Именные от
  хозяина (30.09)**: w17 «МАРК епта, что ты делаешь» (три победы подряд;
  бывший «Хет-трик»), d74 «Я тебе вакцину поставлю» (первая кровь + победа,
  📼), d81 «Кальянщик» (3+ дыма за катку, 📼 — `smokes` из purchase_log),
  d82 «Яшка в Тельняшке» (**с 03.10 — сезонное разовое**: ПОБЕДА на
  Снайпере `HERO_SNIPER=35` на саппорте по `is_support_game` (5+ вардов,
  📼, варды названы в описании) с положительным KDA (K+A > D), 100 ⛽ —
  уточнения хозяина; была ежедневка «победа на морском
  герое»; id оставлен `d82`, чтобы старые выполнения не пропали с полок —
  категория поле, по префиксу ничего не считается; пул ежедневок стал 27,
  ротация дня деплоя перетасовалась один раз), w83 «СуперГимнаст»
  (победа 0 смертей 40+ мин), w84 «Аня лечи меня, АНЯ!» (10 000+ хила),
  s91 «Ваня Виверна» (10 каток на Winter Wyvern за сезон, `HERO_WINTER_
  WYVERN=112`; тайная x101 — 25-я). **Штрафные анти** с ОТРИЦАТЕЛЬНЫМ
  газом: a95 «Чел, ну это жесть» (0–1 убийств и 15+ смертей, −25 — текст
  хозяина «я даже прибавить газа не могу тебе»), a96 «Ливер» (abandon по
  `leaver_status` ≥2, −20); поллер режет газ профиля не ниже 0, клиенты
  рисуют знак сами (`gas < 0 ? "" : "+"`). Нежить `UNDEAD_HEROES`
  (21 герой, список утверждён), ночь `_night` 0–6 МСК, `_halloween_night`
  31.10 после 18:00 (x102). **Январь-2027 «Новый год»** (хозяин 30.12
  «прям новые»): 11 декабрьских d120…x130 retired, вместо них d131…x141 со
  СВОИМИ механиками — d131 «С первого числа начну» (победа в первой катке
  дня, `_first_of_day`), d132 «Отходняк» (победа сразу после поражения в
  тот же день, `_rebound_same_day`), w133 «Каникулы» (победы в 4 разных
  дня недели), w134 «Хоровод» (3 победы подряд на разных героях,
  `_hero_hopping_streak`), w135 «Фейерверк» (100+ убийств за неделю), s136
  «Каникулы по-взрослому» (победы в 10 разных дней, прогресс), s137
  «Крещение» (19.01 победа без смертей, разовое), x138 «С Новым годом!»
  (ночь на 1 января до 06:00), x139 «Старый Новый год» (13-го после 20:00
  или ночь на 14-е), x140 «Ирония судьбы» (победа на герое, которого не
  было в 60-дневном окне, после 10+ каток — `_stranger_hero`), x141
  «Рождество» (7 января). **Плюс большая замена (хозяин 30.12 «прям чуть
  ли не все заменить»)**: ещё 63 старых retired (d01…d16, d72, d75…d80,
  w18…w30, w83, w88…w90, s31…s37, s39, s40, s94, x60…x62, x64…x70, x104,
  x107, x108) и 63 новых d142…d164 / w165…w181 / s182…s191 / x192…x204
  (Radiant и Dire за день, 25-й уровень в поражении, «Крепость устояла»,
  дабл-дабл и трипл-дабл, «Домой до полуночи», блиц ≤20 мин, K+A=27,
  «Отомстил за вчера», «Трезвый день», «Хет-трик дня», суммы за неделю
  (ассисты/строения/лечение/руны/часы), «Без провалов», выходные, обе
  стороны, марафоны по часам/ассистам/нетворсу/денаям/серии/маскам/дням
  недели/рошанам/урону, тайные «2027», «Зеркало», «Чистый саппорт»,
  «Десять подряд» (титул «Непобедимый»), «Двухсотая», «Ровно час»,
  «Невидимка»…; хелперы `_msk/_end_msk/_yesterday_rows/
  _no_two_losses_in_row/_best_win_streak/_roles_won`). Остались живыми
  только именные друзей (d74, d81, d82, w17, w84, s91, x101), s38
  (медаль — поллер), x59/x63 (титулы, особая карточка), командные, анти
  (вечные) и январские d131…x141 — итого новых 74 из 108. Шкурки
  `NEWYEAR_SKINS` теперь в деле только у 26 оставшихся (anti/team/x59/
  x63), остальные ключи — для полок retired. Ёлочные игрушки `tree.py`
  по d120/w122/w123/s126 — декабрьские, ёлки в январе сгорели.
  **Переключение по СЕЗОНУ, не по деплою** (хозяин 30.12: «залить
  сейчас, чтобы обновилось 1 января»): у `Quest` поля `since`/`until`
  («YYYY-MM», until не включая) — декабрьские и 63 старых `until=
  "2027-01"`, все 74 новых `since="2027-01"`; `retired=True` остался за
  хеллоуинскими/ноябрьскими. Модульных `ACTIVE_QUESTS/DAILY_POOL/…` больше
  НЕТ — `active_quests(season)` (кэш по сезону), `daily_pool/weekly_pool/
  secret_quests(season)`, `is_live(q, season)`; ротации берут пул по сезону
  из ключа (`_season_of_key`: «2027-01-05»/«2027-01-W01» → «2027-01»),
  движок — по `m.season` (декабрьская катка, дошедшая до поллера 1 января,
  судится по декабрьскому набору), `/me` и бинго — по текущему. Тест:
  scratchpad `test_january.py` (176, в т.ч. ротация 31.12 декабрьская и
  «Проводил год» жив до конца декабря), `test_december.py` (55) — оба
  набора проверяются своим сезоном.
- `heroes.py` — **«на каких героях уже сыграл»** (хозяин 18.12, десктоп
  3.1.5): `HERO_NAMES` id → имя (статика, незнакомый id — «#id»),
  `hero_detail(rows, pool)` → `{played: [{id,name,games,wins}], pool?}`.
  У `Quest` поля `heroes=fn(ctx, now) -> катки, которые задание считает в
  ТЕКУЩЕМ периоде` и `hero_pool` (герои пула): w20/w122 (победы на разных за
  неделю), w123 (зимние за неделю), s33 (разные за сезон), s91 (Wyvern),
  s126 (победы на зимних за сезон), d120 (зимний сегодня); для срезов «на
  сейчас» в UserCtx добавлены `day_rows_at(dt)`/`week_rows_at(dt)`. `/me`
  кладёт `heroes` в ежедневки/недельные/пулы/марафоны (`_quest_dict(ctx=,
  now=)`). Клиенты: десктоп `components/QuestHeroes.tsx` — чип «🧙 герои:
  N из M» / «героев: N» под описанием (классика и v2), по клику панель: пул
  с галочками у сыгранных и «побед/каток», либо список сыгранных;
  `questWinsOnly(desc)` — задания про «победы» считают только победы.
  Мобилка пока не показывает (поле уже приходит). Тест: scratchpad
  `test_quest_heroes.py` (10), `pw/desktop_polish.js`.
- `themes.py` (бывш. halloween.py) — **сезонные темы**: `theme_for(season)`
  по `THEME_BY_MONTH` — 10 → "halloween", 11 → "nonut" («Недрочабрь»,
  хозяин 31.10), 12 → "xmas" («Рождество», хозяин 01.12), 1 → "newyear"
  («Новый год», хозяин 30.12: «прям новые задания + новогоднее видео;
  иконку, гирлянды и снежинки оставляем» — `NEWYEAR_SKINS` ~88 названий
  без повторов декабрьских, клиенты рисуют тот же зимний декор, календарь
  под заголовком «каникулы», чип «🎆 новый год»; гирлянда над чатами по
  часам клиента — `DECEMBER = [11, 0].includes(getMonth())` в обоих
  сайдбарах десктопа и обоих списках чатов мобилки), каждый год
  само; `quest_name(q, season)` — «шкурки»
  названий (`SKINS[тема]`: октябрь ~40 старых, ноябрь ~86 в стиле «В» —
  ПОШЛЫЕ, выбор хозяина из трёх вариантов; декабрь `XMAS_SKINS` ~88 —
  новогодне-рождественские, без пошлости; именные ачивки друзей, a95 и
  d81 не трогаем; описание, предикат, id и титулы те же — выполнения
  хранятся по id). Названия через `quest_name` идут в /me, полки,
  карточки поллера; `/me.theme` клиенты читают для декора шапки
  (октябрь паутина/паук/🎃, ноябрь 🍆 + блок «Держишься N дней»,
  декабрь 🎄 + адвент-календарь со снегом).
  **Адвент-календарь** `advent_stats(rows, now)` → `/me.advent`
  `{played, won, today, days_in_month, games}`: дни месяца с хотя бы
  одной каткой (🎁) и с победой (⭐); считается всегда, клиенты рисуют при
  theme == "xmas" (десктоп `components/XmasDecor.tsx` панелью над шапкой
  прогресса — плюс 14 снежинок CSS-анимацией, `prefers-reduced-motion`
  уважается; мобилка `components/XmasDecor.tsx` — тот же блок, снег
  статикой).
  **Счётчик воздержания** `abstinence_stats(rows, now)` → `/me.abstinence`
  `{days, slips, today, days_in_month, games}`: срыв = катка с
  `SLIP_DEATHS=10`+ смертями, дни с последнего срыва текущего месяца (без
  срывов — номер дня), `slips` — дни месяца со срывом (крестики в
  календаре); считается всегда, клиенты рисуют при theme == "nonut"
  (десктоп `components/NonutDecor.tsx` панелью над шапкой прогресса,
  мобилка `components/NonutDecor.tsx` — тот же блок). **Retired**:
  `Quest.retired=True` — задание снято с ротаций, но живёт в BY_ID ради
  полок (с 01.11 — 11 хеллоуинских: d71, d73, w85–w87, s92, s93, x102,
  x103, x105, x106; с 01.12 — и 11 ноябрьских d109…x119, вместо них
  декабрьские d120/d121, w122–w124, s125/s126, x127–x130 — «Рождество»:
  зимние герои `WINTER_HEROES` (CM, Wyvern, Lich, AA, Tusk, Drow, Jakiro,
  Bristleback, Magnus, Lone Druid; `is_winter`), «Дед Мороз» 25+
  ассистов, «Санта-Клаус» 15+ ассистов без смертей, «Адвент-календарь»
  s125 = катка в 24 разных дня, «Сочельник» 24.12, «Проводил год» 31.12
  после 20:00, «Снежный король» 5 побед подряд на зимних (титул; хелпер
  `UserCtx.pool_win_streak_ending_at(m, pool)`), «Куранты» 12/12;
  вместо них d109/d110, w111–w113, s114/s115, x116–x119
  — «Недрочабрь»: не фидить, терпеть, не срываться; новые хелперы UserCtx
  `low_death_streak_ending_at`, `low_death_win_streak_ending_at`,
  `season_low_death_streak`). Пулы/движок/бинго/`/me` ходят по
  `ACTIVE_QUESTS`; строки из QUESTS НЕ удалять. Бинго — 20 живых тайных
  (открытые хеллоуинские из сетки ушли, на полке остались). Тест:
  scratchpad `test_november.py` (42) + `test_november_api.py` (14).
- `engine.py` — уровни (см. «Смысл»: `LEVEL_CAP`, `NEW_CURVE_FROM`,
  `gas_for_level`, `level_for_gas`, `level_progress`), UserCtx (строки за
  60 дней, ключи выполнений, стрики, day/week_rows,
  `undead_win_streak_ending_at`, `lose_streak_before` для «Восставшего»,
  `season_rows_up_to` для «25-й катки на герое»), TeamCtx
  (lineup_prev_result для «Спина к спине»/«Реванша»),
  evaluate_match/evaluate_team, extract_player_facts (разбор /matches/{id}:
  мультикиллы, варды, руны, рошаны своей стороны, аегисы по слоту, own_rax
  по маске бараков, итемы для рапиры id=133, `smokes` из purchase_log,
  `leaver` (leaver_status), `ally_heroes`/`enemy_heroes` по player_slot;
  parsed = version!=null).
- `poller.py` — джобы: poll_matches (каждые DOTA_POLL_MINUTES),
  recheck_parses (20 мин, дотягивает 📼 до 8 попыток/36ч, сам заказывает
  парс), refresh_ranks (час; «Восхождение» = рост МЕДАЛИ rank_tier//10;
  пустой rank_tier НЕ затирает старый), weekly_roast (Пн 03:25 МСК, cron
  00:25 UTC c misfire_grace 20ч; «Дно недели» мин. 5 игр, худший винрейт,
  тай-брейк больше поражений; рецидив → «Якорь сезона»). ВСЕ джобы под
  общим `_JOB_LOCK` (asyncio) — иначе гонки за газ/дубли. Циклы ходят по
  СНАПШОТАМ простых значений и перечитывают User свежим select-ом
  (rollback экспайрит сессию — см. грабли №2). Отвязанные отфильтрованы
  везде (анти-подмена анонимами: у них account_id=null). Командные: 2+
  привязанных в одном match_id на одной стороне (не по party_id!),
  team_key/size пишутся в строки; карточка одна на квест со всеми именами.
  Карточки: `/quest_card {json}` (kind: quest/anti/team; special:
  rampage/fullstack; items с названиями через `quest_name` (шкурки
  сезона), gas_total, level, new_level — уровни по шкале сезона, газ после
  штрафных анти не ниже 0) — БЕЗ expires_at.
  `_post_card(db, chat, sender, payload, push_title/body)` — общий постилка
  карточек (поллер + финал).
- `bets.py` — **ставки** ⛽ на катки (свои и чужие): рынки match/kills/
  kda/roshan/streak (смертей НЕТ — некуда фидить). Анти-руин: на себя
  только «за успех» (win/over), ставка на другого аннулируется если
  ставивший сам в катке (по account_id состава), линии kills/KDA — от
  средних цели (20 каток, «принтер» не собрать), стейк 10..500 (было 100,
  хозяин поднял 02.10; стрик по-прежнему 50/30/10: выплата ×2^K, джекпот
  ≤320). **Ва-банк** (02.10): `BetIn.all_in=true` — стейк = ВЕСЬ газ
  сезона мимо потолка (stake в запросе игнорируется), на стрик нельзя,
  минимум STAKE_MIN; после коммита `_announce_all_in` постит в
  компендиум-чаты ставящего текст от его имени «🎰 ВА-БАНК: … Чел реально
  еб*нутый, поверил в себя. Ну верим верим» (`ALL_IN_ROAST`, фраза
  хозяина) + пуш остальным участникам без троттлинга; ошибка объявления
  ставку не откатывает. Клиенты: кнопка «ВА-БАНК · N⛽» рядом с ПОСТАВИТЬ
  (десктоп `window.confirm`, мобилка Alert, в PWA `window.confirm` — Alert
  react-native-web пустышка), скрыта на стрике. Эскроу списывается сразу
  атомарным UPDATE (gas >= stake), выплата/возврат — атомарным UPSERT в
  профиль сезона КАТКИ + ratchet comp_max_level (`recalc_max_level`:
  максимум по сезонам, каждый по СВОЕЙ шкале, старые сезоны в зачёт не
  выше 12 — там косметика кончалась на 12-м, а «сороковые» сентября
  получили бы всё новое даром; снимает косметику ниже порога, включая
  цвета второй палитры, рамку legend и ключи comp_extra). **Пересчёт
  вниз — при ПРОИГРЫШЕ (`_finish` won=False, + profile_updated), НЕ при
  размещении** (до 02.10 звался в place_bet: ва-банк обнулял газ и снимал
  всю косметику сразу, а выигрыш её не возвращал — ревью 02.10); эскроу
  открытой ставки уровень не трогает, в UI так и написано «проигранные
  ставки могут его опустить». Резолюция в
  _process_new_match (первая катка цели с started_at > placed_at; стрик
  копит progress/progress_at — поздняя катка задним числом серию не
  путает), рошан-ставка липнет к катке (match_id) и ждёт recheck_parses.
  TTL-возвраты в sweep_expired (конец poll_matches): 24ч без катки,
  стрик 7 дней, без парса 48ч. Карточка `/quest_card kind=bet_result`
  (одна на катку, все итоги) в компендиум-чаты цели + адресные пуши.
  Одна открытая ставка на пару (ставящий, цель). API: GET/POST
  /api/compendium/bets (обзор: газ, цели с линиями, открытые всех,
  моя история; отмены ставок НЕТ — поставил, терпи).
- `weekly.py` — «Итоги недели»: Вс 21:00 МСК (18:00 UTC) карточка
  week_recap — топ-3 по газу за неделю (QuestCompletion с Пн 00:00 МСК),
  винрейт (мин. 3 катки), «Граммар-наци недели» (прирост
  grammar_errors над users.grammar_wk_base; база срезается тут же
  ВСЕМ; миграция 0010 бэкфиллит базу — иначе первая карточка судила бы
  по счётчику за всю историю). Пустая неделя — молчим; пропущенное
  воскресенье не догоняем, misfire_grace 2ч — не дольше: за полночью
  МСК уже «новая» неделя. Отправитель — топ-газ участник, фолбэк
  создатель.
- `finale.py` — **финал сезона**: cron 1-го числа 12:00 МСК (09:00 UTC,
  misfire 20ч; полдень — зазор под parse-рецеки и ночные даунтаймы
  OpenDota), под общим `_JOB_LOCK` поллера + дополнительный прогон при
  КАЖДОМ старте сервера (джобстор in-memory — рестарт поверх крона иначе
  терял запуск; внутри гард «1-го числа до полудня МСК — рано»).
  Закрывает ВСЕ незакрытые прошлые сезоны (не только вчерашний): снапшот
  таблицы в season_results (идемпотентно — сезоны, уже имеющие строки,
  пропускаются; только gas>0; сортировка -gas, тай-брейк username; level —
  по шкале ТОГО сезона), карточка `/quest_card kind=season_final`
  (season_name родительным — MONTHS_GEN, podium топ-3, `theme` сезона
  если есть) во все compendium_enabled-группы + пуш.
  Отправитель карточки — лучший по месту УЧАСТНИК конкретного чата
  (фолбэк — создатель чата): чемпион может не состоять во всех группах.
  Цикл по чатам — снапшот id + перечитка Chat/User на итерацию, ошибка
  одного чата роллбэчится и не травит остальные (грабля №2). Награды НЕ
  в колонках — выводятся из season_results запросами. Совсем поздний
  парс (recheck до 36ч) может докапать газ в закрытый сезон — снапшот НЕ
  пересчитывается, это осознанно.
- `api/compendium.py` — /me (ротации+done, марафоны с прогрессом, анти done
  только текущего сезона, трофеи, cosmetics; плюс `theme`, `intro_version`,
  `level`/`level_progress`/`level_target` по шкале сезона, `level_cap` —
  None у сезонов на старой шкале: клиенты пишут «МАКС» по
  `level >= level_cap`, и сентябрьский «40-й» иначе стал бы «МАКС · 30»;
  в ответе для непривязанных theme/intro_version тоже есть), /season
  (таблица привязанных, строки несут `comp_extra`), /user/{id} (чужая
  полка, desc у тайных «???»), PATCH /cosmetics (валидация по
  comp_max_level — уровню ЛУЧШЕГО сезона, см. bets.py: значок ур.2, титул
  ур.4 из заработанных, цвет ур.6 из NAME_PALETTE, рамка lime ур.8 /
  animated ур.12; золотой /dota ур.10 — авто). **Косметика октября
  (уровни 13–30, фаза 1 — «видно в чате у всех»)** хранится одним JSON
  `users.comp_extra` `{badge_emoji, glow, bubble, custom_title, star}`
  (миграция 0016), правится ключом `extra` в PATCH (частично; пустое/
  false = снять): значок-эмодзи у ника вместо ⛽ из `BADGE_EMOJI` (ур.13),
  вторая палитра `NAME_PALETTE_2` для цвета ника (14; цвет из неё
  проверяется отдельно), свечение ника `glow` (15), цветная обводка своих
  пузырей `bubble` из любой палитры (17), свой титул `custom_title` до 20
  символов (19; ЛЮБОЙ текст — хозяин в курсе), рамка `legend` (25,
  `LEVEL_FRAMES`), звезда `star` у ника (30), **рубашка карт в покере
  `card_back` (16, из `CARD_BACKS` = lime/blood/gold/pumpkin/ice/void;
  02.10 — хозяин спросил «где рубашки», первая ласточка фазы 2)**:
  сервер хранит только имя и отдаёт его в `PokerSeatOut.card_back`
  (api/poker.py `_table_to_out` из comp_extra хозяина места; обновляется
  вместе со столом, не по profile_updated), рисуют клиенты кодом по имени
  (десктоп `components/CardBack.tsx`, мобилка `components/CardBack.tsx`,
  одни цвета) на ЗАКРЫТЫХ картах соперника (`CardView back=`), заглушки
  общих карт — без рубашки. `_cosmetics_dict` отдаёт
  `level_cap/extra/palette2/badge_emojis/card_backs`, `_broadcast_profile`
  в users.py шлёт comp_extra в profile_updated, UserOut несёт comp_extra.
  Фаза 2, остаток (отложено): неоновая рамка, фон профиля, реролл задания,
  лимит ставки (сделан иначе — 500 + ва-банк), рамка аватара в покере,
  второй слот титула, корона, дота-карточка, золотой ник в покере, зал
  славы.
  `intro_version()` — sha256(первый МБ + размер) ролика-заставки из
  uploads, считается раз на процесс: клиенты хранят «отключить заставку»
  вместе с ним, новое видео = флаг слетает, ролик у всех играет ещё раз.
  UNLOCKS/палитры — там же. **«Бинго» тайных** (просьба хозяина 01.10):
  `/me.bingo` — клетка на каждую из 20 пасхалок (`SECRET_QUESTS` по num,
  `_bingo()`): открытые — за ВСЁ время (коллекция, не сезон) с name/desc/
  gas/first_at/count, закрытые несут ТОЛЬКО id/num/open=false (ни имени,
  ни описания — тайна). Только своё: в `/user/{id}` не отдаётся. Клиенты:
  вкладка БИНГО — десктоп `components/BingoTab.tsx` (сетка 5 колонок,
  открытая клетка золотая с описанием, закрытая — замок и «???»), мобилка
  `screens/compendium/BingoGrid.tsx` (4 колонки, тап по открытой —
  подробности под сеткой; без `bingo` от старого сервера — подсказка
  «сервер не обновлён»). **Финал**: рамки gold/silver/bronze
  валидируются МЕСТОМ 1/2/3 в любом сезоне (PODIUM_FRAME_PLACE, не
  уровнем), титулы «Чемпион <месяца>» (_champion_titles) дописываются в
  _earned_titles и носятся С ЛЮБОГО уровня (обход замка ур.4 — титул за
  место), podium_frames в cosmetics-ответах, GET /seasons — архив
  закрытых сезонов (до 12, роут ПЕРЕД /season).
- `prizes.py` — **приз чемпиону сезона** (миграция 0014: season_prizes —
  пул, season_prize_draws — снапшот на сезон, unique). Пул (title,
  hint1..3, weight 1..100, active) ведёт админ: GET/POST /prizes,
  PATCH/DELETE /prizes/{id} — все под `_require_admin`. Розыгрыш POST
  /prize/draw — ТОЛЬКО админ, один на сезон (unique + IntegrityError →
  400), взвешенный `random.Random(sha256(season:SECRET_KEY))` по активным
  — детерминирован, в draw снапшотятся название и подсказки (правка/
  удаление из пула потом ничего не меняют). Тизер GET /prize (все):
  drawn/revealed, `hints` — открытые по `HINT_DAYS=(8,15,22)` числам МСК
  (`hints_unlocked`; прошлый сезон — все), `next_hint_day`, после
  раскрытия title/winner, `last` — последний раскрытый ДРУГОГО сезона.
  Финал (`finale._finalize_one`) после снапшота таблицы зовёт
  `prizes.reveal(db, season, champion)` (идемпотентно), кладёт
  `payload["prize"]={title, winner}` в карточку season_final и в пуш;
  ошибка приза роллбэчится и финал не роняет; season_results при этом уже
  закоммичены и сезон в pending больше не попадёт — поэтому
  `_catch_up_prizes` в конце `finalize_season` раскрывает такие призы
  задним числом по чемпиону из season_results (без второй карточки;
  сезон без результатов не трогает). Финал закрывает ПРОШЛЫЙ
  месяц, когда текущий уже новый — поэтому раскрытый приз клиенты
  показывают строкой «🏆 <месяц>: «приз» — чемпион» из `last`, а
  `revealed` текущего сезона в проде почти не встречается. Дарит хозяин
  руками — приложение только выбирает и объявляет. Клиенты: десктоп
  `PrizePanel` в CompendiumPage (между шапкой и вкладками; «???» +
  подсказки + 🔒 следующая дата; админу — «🎲 Разыграть» с confirm и
  «Пул призов» — модалка `PrizePoolModal` со списком, весами и честными
  процентами шанса, формой добавить/править, тумблером вкл/выкл;
  перечитка по карточке season_final и в полночь МСК), мобилка —
  read-only блок в CompendiumScreen (виден только когда drawn или есть
  last; 404 старого сервера — блока нет). Строка приза — и в карточке
  season_final (ChatArea/ChatScreen). Тест: scratchpad `test_prizes.py`.
- `tree.py` + `api/tree.py` — **«Ёлка»** (хозяин 01.12: «ёлку
  куда-нибудь, менять на разные, наряжать игрушками: за достижения, за
  задания, за газ»; ответы: своя у каждого; игрушки за задания сезона +
  за газ + за уровень и трофеи + подарки друзьям; свободная развеска;
  голосование «Ёлка года» в конце декабря, приз — титул + золотая
  игрушка; 1 января ёлки сгорают, ёлка победителя в архиве). Миграция
  0018: `xmas_trees` (user+year unique, `tree_type`, `layout` JSON
  `[{uid, key, x, y, from_id?, from_name?}]`, x/y — доли 0..1, `burned`,
  `archived`), `xmas_ornaments` (экземпляры: shop / gift / tree /
  contest, одна строка = одна штука), `xmas_votes` (год+голосующий
  unique), `xmas_contests` (год unique, победитель). Ревью 02.12:
  `MAX_PLACED`=60 — на СВОИ игрушки, подарки сверх лимита (клиенты
  считают так же, `from_id`); `lock_user` (`SELECT users FOR UPDATE`) в
  buy/gift/get_or_create_tree — дабл-тап/два устройства иначе списывали
  дважды или ловили unique-500 на создании ёлки; `resolve_contest` под
  `_RESOLVE_LOCK` + IntegrityError на unique года = «уже подведён»
  (cron и догон при старте могут сойтись), объявление — отправитель
  победитель, если он в чате, иначе создатель (как finale), ошибка
  одного чата не травит остальные; титул «Ёлка года» — в
  `api/compendium._prize_titles` (вместе с чемпионскими) и носится с
  ЛЮБОГО уровня. Каталог в коде:
  `TREE_TYPES` (ель 0, сосна 60, туя 90, пихта 120, пальма 200, кактус
  200 ⛽), `ORNAMENTS` 48 шт. с источником shop (цена) / quest (id
  декабрьского задания: d120→⛄, x129→👑…) / cat (любое задание
  категории за сезон: daily 🟠, anti 🪨…) / level (5…30: 🍬👼🌙☄️🦌💎) /
  title (Рампага 🌟, Безупречный 😇, Чемпион 🏆, Жесть 🔥, Ливер 💀, Дно
  недели 💩…); золотая `gold_<год>` 🏅 только победителю. **Открытия НЕ
  хранятся** — `unlocked_keys()` считает из QuestCompletion сезона
  `<год>-12`, `comp_max_level` и титулов (uid = key); купленные/подарки
  — строки (uid = `i<id>`). `validate_layout`: только свои uid, подарки
  (from_id) снять нельзя (вернутся из prev_layout), 0..1, ≤60.
  Подарок = покупка игрушки другу (цена + `GIFT_FEE`=10) → экземпляр у
  получателя + сразу в его `layout` случайной точкой + пуш. Фазы
  `phase()`: decorate (1–29.12) / voting (30–31.12, `VOTE_DAY_FROM`) /
  burned (январь: `tree_year()` = прошлый год) / off; PUT/buy/gift только
  в decorate|voting, vote только в voting. `resolve_contest()` — cron
  31.12 21:10 UTC (= 1 января 00:10 МСК) + догон при старте через 150с
  (идемпотентно по XmasContest): победитель по голосам, тай-брейк
  больше игрушек, затем раньше обновлялся; все ёлки года burned, у
  победителя archived + `gold_<год>` + титул «Ёлка года <год>» (его
  добавляет `api/compendium._earned_titles` из XmasContest) + текст в
  компендиум-чаты от имени победителя. API `/api/compendium/tree`: GET
  (состояние: tree, collection с `placed`, catalog с `unlocked`, trees с
  `owned`, gas, vote, contest), PUT (tree_type/layout), POST /buy
  (`tree:<key>`|`orn:<key>`, газ через `bets.try_debit` текущего сезона),
  POST /gift, GET /gallery (все ёлки года + `without_tree` для подарков;
  голоса видны только после итога), GET /archive (archived), GET
  /user/{id}, POST /vote (за себя 400, без ёлки 404, переголосовать
  можно). **Рисунок ёлок — `treeArt.ts`** (хозяин 02.12 «максимально
  детализированной»): чистый генератор без React, КОПИЯ в `client/src/
  renderer/components/` и `mobile/src/components/` (как pokerAssist —
  править оба); детерминированный LCG на тип → список примитивов
  (path/line/rect/circle/ellipse) + линейные градиенты, холст 300×400;
  хвойные — ярусы «лап» с зубчатым провисающим краем, тенью, градиентом,
  иголочной штриховкой (ОДНИМ path на ярус — на нативе сотни элементов
  дорого, итого 23–58 примитивов на ёлку) и снегом по кромке; пальма —
  сегментный ствол, перистые листья, кокосы; кактус — рёбра, колючки,
  цветы. `burned` перекрашивает всё в пепел в самом генераторе (`ash`),
  CSS-фильтров на нативе нет; id градиентов с префиксом тип+состояние —
  в галерее десктопа несколько ёлок делят DOM. Blur нет — тень на земле
  двумя эллипсами. Рендер: десктоп `TreeShape` в `XmasTree.tsx` (SVG,
  viewBox 300×400 с `slice` на холсте 320×420), мобилка `TreeShape` в
  `XmasTreeTab.tsx` (react-native-svg: Defs/LinearGradient/Stop,
  `translateY` у теней). Лист всех типов: scratchpad `pw/shot_tree_art.js`
  + `pw/sheet.js`. Клиенты: десктоп `components/XmasTree.tsx` (`TreeCanvas` — SVG
  ёлка по типу 300×400 + игрушки `<Emoji>` абсолютно поверх, drag
  pointer-событиями, двойной клик — снять, сохранение PUT с дебаунсом
  500мс; `XmasTreeTab` — секции МОЯ ЁЛКА / МАГАЗИН (купить, подарить
  через select друга) / ЁЛКИ ДРУЗЕЙ (смотреть, голосовать) / АРХИВ;
  пожар — 🔥 CSS-анимацией + серая ёлка), вкладка «ЁЛКА 🎄» в
  CompendiumPage видна при theme xmas ИЛИ в январе по часам клиента;
  мобилка `screens/compendium/XmasTreeTab.tsx` — то же на
  react-native-svg, drag через PanResponder, двойной тап — снять,
  модалки для чужой ёлки и выбора кому дарить. Тест: scratchpad
  `test_tree_api.py` (45: открытия, покупки, валидация раскладки,
  подарок не снять, галерея, фазы голосования, итог/пожар/архив/титул,
  идемпотентность), `pw/shot_tree.js` (десктоп + PWA).
- `app/opendota.py` — клиент: **строго IPv4** (`local_address="0.0.0.0"` —
  лечит зависший IPv6 VPS), таймауты connect=5/read=25, retries=2.
  resolve_link_input: /profiles/id64, /id/vanity (нужен STEAM_API_KEY),
  Dotabuff/OpenDota-ссылки, голый steamID64 или Friend ID. Лимит free:
  2000/день, 60/мин — при >20 привязанных поднять DOTA_POLL_MINUTES.
- Тизер: `server/assets/compendium/intro.mp4` (в репо, H.264+AAC) — lifespan
  копирует в uploads-том → `/uploads/compendium/intro.mp4` (сверка по
  размеру И sha256 — ролик того же размера тоже доедет). Замена видео =
  замена файла в репо + деплой сервера; `intro_version` меняется сам, и
  заставка снова показывается каждому по разу (просьба хозяина 30.09 —
  обещал прислать новый ролик). **Сезонный override** (30.12):
  `intro_<YYYY-MM>.mp4` рядом — в этот сезон раздаётся он; синк гоняется
  ещё и cron'ом 21:01 UTC, кэш отпечатка сбрасывается при подмене.
- Миграции `alembic/versions/`: 0001 базовая, 0002 push_tokens,
  0003 компендиум, 0004 косметика, 0005 BIGINT+unique на dota_account_id,
  0006 web_push_subscriptions, 0007 chats.is_notes + reminders,
  0008 season_results (unique season+user), 0009 bets,
  0010 users.dota_presence_visible + grammar_wk_base (бэкфилл),
  0011 пересчёт comp_max_level под «уровень лучшего сезона»,
  0012 polls/poll_options/poll_votes/pinned_messages,
  0013 покер: настройки стола + режим «за газ» (poker_tables/poker_seats),
  0014 season_prizes + season_prize_draws (приз чемпиону),
  0015 uq_poker_seat_user (одно место на юзера за столом, с дедупом),
  0016 users.comp_extra (JSON) + срез comp_max_level до 12 (октябрь-2026:
  новая шкала и косметика 13–30 — старые «сороковые» не должны получить
  всё даром; что было открыто ≤12, остаётся),
  0017 users.is_bot (бот с нейросетью, app/ai.py),
  0018 xmas_trees / xmas_ornaments / xmas_votes / xmas_contests («Ёлка»,
  app/compendium/tree.py),
  0019 messages.mention_ids JSONB + GIN (упоминания, app/mentions.py).
  Только добавления; прогоняются сами на старте.

## Клиент десктоп (`client/`, Electron + React + Vite)

- **Новый интерфейс (v2, с 2.3.23)** — редизайн по пакету дизайнера
  («Клод Дизайн», архив `Гандола_чат-project.zip` 15.12: `v2/README.md`
  + прототипы React/Babel; выбор хозяина — rail режимов (вариант A) и
  4 раздела Гандолиума (вариант 1)). Включается тумблером «Новый
  интерфейс» в меню настроек (классика: шестерёнка сайдбара; v2: меню
  шестерёнки в rail), `services/ui.ts` (`gandola-ui`, класс
  `body.ui-v2`, `useUi`); **выключен — прежний UI без изменений**
  (решение хозяина 15.12: «потом, если всем понравится, старый
  отключу»). Код — `src/renderer/v2/`: `theme.ts` (токены двух шкурок:
  Lagoon = тема «Discord», Neo — свои цвета из localStorage уважаются;
  `useV2Theme`), `primitives.tsx` (V2Avatar/Nick/Pill/Chip/Btn/
  SectionLabel/Bar/Scanlines/Corners/Dot — порт `v2/tokens.jsx`),
  `V2Rail.tsx` (56 px: Чаты с бейджем непрочитанных / ⛽ Гандолиум с
  кольцом уровня / Заметки; внизу шестерёнка с меню Профиль/Тема/
  тумблер/обновления/Выйти; режим выводится из состояния Main —
  `railMode`), `V2Sidebar.tsx` (поиск людей + фильтр чатов по имени,
  Ctrl+K, чипы Все/Непрочит./Группы/ЛС, плашка заявок админу, секции со
  счётчиками, строки с превью/временем/пиллом, карточка пользователя с
  тумблерами микрофона и звука — они ходят событиями window
  `gandola-call-toggle-mic`/`-deafen`, VideoCall шлёт `gandola-call-
  state`; «Проверить обновления» из rail — событие
  `gandola-check-updates`). Общая логика сайдбара (непрочитанные,
  онлайн, созвоны, столы, заявки, автообновление, бейдж таскбара и
  трей) вынесена в `components/useSidebarData.ts` и используется ОБОИМИ
  сайдбарами — классика переведена на хук один в один. `styles/v2.css`:
  шрифты v2 и переопределение КЛАССИЧЕСКИХ CSS-переменных под палитру
  Lagoon для `body.ui-v2.theme-discord` — внутренние экраны (ChatArea,
  Гандолиум, профиль, покер, звонок) пока прежние и обязаны сидеть в
  той же палитре; переезжают по одному, каждый отдельным PR за тумблером
  (чат → Гандолиум 4 раздела → звонок в main-области с докнутой полосой
  → настройки оверлеем → вход). Свой пузырь в ChatArea — через
  `--bubble-mine` в обеих темах (в классике = `--accent`, в Lagoon
  `#2f6fe0`). **Шрифты**: `@fontsource/inter` и `@fontsource/jetbrains-
  mono` 400–700 импортируются в `index.tsx`; классические стеки
  `--font-sans/--font-mono` НЕ содержат Inter/JetBrains Mono нарочно —
  до 2.3.23 файлов в сборке не было, люди видели системные Arial/
  Consolas, и старый вид не меняем; v2 ставит их классом `body.ui-v2`.
  Из README дизайнера НЕ делаем «Живой матч» (OpenDota не отдаёт
  текущий матч игрока; только через Dota 2 GSI — отдельная фича),
  «выбор чатов для карточек» остаётся тумблером группы (хозяин 15.12),
  иконку не меняем, мобилка — после десктопа. Серверные пункты
  (упоминания «@ мне», тихие часы + утренняя сводка, глобальный поиск,
  ставка на идущий матч) — отдельными PR, когда дойдёт очередь.
  Проверка: scratchpad `pw/shell_v2.js` (23 проверки: тумблер
  туда-обратно, rail, фильтры, Ctrl+K, обе темы, классика без rail и без
  Inter в стеке).
  **Переписка v2 (2.3.24)**: логика ChatArea вынесена ОДИН В ОДИН в хук
  `components/useChatLogic.ts` (состояние, WS, подгрузка/скролл, mark_read
  по видимости, contenteditable ↔ markdown, вложения пачкой, поиск,
  уведомления) — классический `ChatArea.tsx` деструктурирует его результат
  под прежними именами, JSX не менялся; `v2/V2ChatArea.tsx` — та же логика,
  разметка по макету `v2/chat.jsx`: группировка по автору (`first` = другой
  автор / >5 мин / после карточки), hover-панель `.v2-actions` (реакция с
  пикером, ответить, переслать, закрепить, изменить, «ещё» = контекстное
  меню), **служебные карточки вне пузыря** (`v2/cards.tsx`: `isCardMessage`
  + `CardFrame` с цветной полосой; V2QuestCard со всеми kind'ами, V2PollCard,
  V2DotaCard с колонками ГОТОВЫ/ЖДЁМ, V2PokerCard, V2CallCard с «Позвонить»,
  V2ReminderCard — логика как в ChatArea), индикатор доставки `ReadBar`
  внутри пузыря рядом со временем, закрепы плашкой «ЗАКРЕП N ИЗ 20»,
  LIVE-полоса созвона, «↓ N новых», композер с форматированием ВНУТРИ поля
  и подсказками, Esc в поле снимает ответ (stopPropagation — иначе Main
  закрыл бы чат). Из ChatArea экспортированы `ReadBar`/`ReadStatus`/
  `PollComposeModal`/`ReminderModal` (переиспользуются). `v2/V2Members.tsx`
  — панель участников: блок «В созвоне» с Присоединиться/Перейти сюда, «В
  Доте» (useDotaPlaying), онлайн с ролями создатель/админ, офлайн,
  добавить/покинуть/удалить; сворачивается кнопкой в шапке чата
  (`gandola-v2-members`). Main при ui=v2 рендерит V2ChatArea (+ compact в
  колонке у покера) и V2Members вместо ChatArea/MemberList. Контекстные
  меню обоих чатов помечены `data-ctx-menu` (тесты). **Разделители дат —
  sticky внутри блока СВОЕГО дня** (`<div data-day>` на каждую группу,
  3.1.7): в плоском списке все разделители липли к top:0 разом и
  накладывались — края «── 06.12.2026 ──» торчали из-под «── ВЧЕРА ──»
  (баг хозяина 22.12); тест scratchpad `pw/date_sticky.js` (скролл
  шагами, пересечений пилюль 0, на старом коде ~780). Проверка: scratchpad
  `pw/chat_flow.js classic|v2` (два пользователя: отправка, прочитанность
  3 деления, ответ, реакция, правка, закреп, поиск, удаление, созыв /dota с
  «Играть», опрос с голосованием, «печатает» — 16 проверок в каждом
  режиме). Ловушка теста: прочитанность отмечается только у НИЗА ленты и в
  фокусе окна, а карточки (опросы) подгружаются после первого скролла и
  растягивают ленту — перед проверкой докручивать вниз и bringToFront.
  **Гандолиум v2 (2.3.25)**: логика CompendiumPage вынесена ОДИН В ОДИН в
  `components/useCompendiumLogic.ts` (`useCompendiumLogic`: /me, заставка с
  отпечатком/«отключить»/громкостью, таблица сезона, архив, полки чужих
  трофеев, отсчёт ротации, обновление по карточкам и в полночь;
  `useBetsLogic` — форма ставки и `place()`; константы BLOOD/GOLD/
  seasonName/fmtLeft/INTRO_* тоже там, классика импортирует их обратно);
  классический CompendiumPage деструктурирует хук, разметка не менялась,
  `CosmeticsTab`/`PrizePanel`/`PrizePoolModal`/`TrophyChip` экспортированы.
  `v2/V2CompendiumPage.tsx` — макет `v2/gandolium.jsx` вариант 1 (выбор
  хозяина): тонкая гирлянда 10 px (декабрь), шапка в две строки (сезон·тема·
  день/финал·Steam·«Заставка»·✕; аватар с пиллом уровня, ник с титулом,
  полоса `level_progress/level_target`, каток/побед/винрейт/место/звание),
  4 раздела + ЁЛКА в декабре и январе: ЗАДАНИЯ (баннер ёлки, адвент/
  недрочабрь-панель, чипы Все/Ежедневные n/5/…/Анти + «скрыть выполненные»,
  группы сеткой 2 колонки с «весь пул», справа колонка «Сегодня» с
  ежедневками, призом компактно и недельными), СЕЗОН (таблица: клик = полка
  трофеев; справа PrizeCard с розыгрышем/пулом для админа и архив сезонов
  раскрывающийся), СТАВКИ (кошелёк + конструктор: цели чипами, рынки
  списком, стороны/серия, пресеты стейка, ВА-БАНК; справа открытые и моя
  история), КОЛЛЕКЦИЯ (трофеи плитками 3 колонки, бинго 5 колонок, справа
  превью «так выглядит твоё сообщение» и классический `CosmeticsTab` в
  панели — редактор не дублируем), ЁЛКА = классический `XmasTreeTab`.
  Main при ui=v2 и appMode=compendium рендерит V2CompendiumPage. Проверка:
  scratchpad `pw/gandolium_v2.js` (20 проверок: разделы, фильтр, весь пул,
  полка, ставка на Костяна 50⛽, свой титул целиком, ёлка, Esc, Neo) —
  тестовому gandola нужен `comp_max_level=20` (`update users set
  comp_max_level=20 where username='gandola'`), иначе строки косметики
  заперты; классика — `pw/title_focus.js`.
  **Звонок v2 (2.3.26)**: `VideoCall` остаётся смонтированным на верхнем
  уровне Main (иначе звук рвётся при смене чата), а в v2 рисует ПОРТАЛАМИ:
  пане — в слот основной области (`callPaneEl`, показывается, когда открыт
  чат звонка и не нажато «Свернуть»; профиль/инфо группы/Гандолиум
  вытесняют), докнутую LIVE-полосу `V2CallBar` — в слот над содержимым
  (`callBarEl`, рендерится для любого экрана, пока звонок идёт).
  `docked` считает Main (`callPaneShown`), «Свернуть» = `onDock`,
  «Развернуть» = `expandCall` (активный чат = чат звонка). Пока слота нет
  (кадр между сменами экрана) — только HiddenAudio. Эффект переподключения
  локального видео зависит и от `v2PaneEl`. Шапка пане: Сетка / Фокус
  (`focusBest`: чужой экран → свой экран → первый участник, раскладка
  fill) / Свободно + «Свернуть»; контролы — капсула, те же кнопки.
  Классическая плавающая плашка (`callMiniPos`) в v2 не используется. Main:
  содержимое правее сайдбара обёрнуто в колонку (полоса сверху + ряд) — в
  классике это та же обёртка, разметка не изменилась. Проверка: scratchpad
  `pw/call_v2.js` (15 проверок: пане правее сайдбара, Фокус, другой чат →
  полоса и звук держится, Развернуть, Свернуть, микрофон из полосы, полоса
  в Гандолиуме, завершение из полосы; второй участник в классике) и
  `pw/call_fill.js` (классика).
  **Настройки и вход v2 (3.1.1 — хозяин 16.12: «конечную версию давай
  сделаем 3.1.1»; 2.3.22–2.3.26 в релиз не выходили, их пункты «Что
  нового» собраны в 3.1.1 — окошко показывает только текущую версию)**:
  `v2/V2Settings.tsx` — полноэкранный оверлей над body Main
  (`settingsOpen`/`settingsSection`, раздел помнится на сессию) с левым
  меню Профиль / Dota 2 и Steam / Уведомления / Оформление / Звук и
  устройства / Горячие клавиши / Обновления (пилл версии, «новая» когда
  скачано) / Нашёл баг, внизу «Выйти»; Esc закрывает (хендлер Main
  проверяет `settingsOpen` первым; Esc в поле ввода — stopPropagation).
  Шестерёнка rail открывает оверлей (всплывающего меню больше нет),
  карточка пользователя в сайдбаре и любой «свой профиль» в v2 —
  `openProfile(u)` в Main → настройки, раздел «Профиль»; чужие профили —
  по-прежнему `ProfilePage`. Логика профиля вынесена ОДИН В ОДИН в
  `components/useProfileLogic.ts` (`useProfileEditor`, `useDotaLink`,
  `useBugReport`, `useApkInfo`, `useQrDataUrl`, `formatLastSeen`,
  `APK_URL`/`PWA_URL`), классический ProfilePage деструктурирует хуки,
  JSX не менялся; `AdminCleanup` экспортирован и встроен в раздел
  «Профиль» для админа. Разделы: Профиль (аватар, ник/статус/о себе
  инлайн-редактором `EditField`, метрики визит/ошибки/уровень из compMe,
  чипы статуса «в Доте» — по Steam / по процессу (только в Electron) /
  невидимка = `dota_presence_visible`, QR на APK и PWA); Dota 2 и Steam
  (карточка привязки со званием, Обновить/Отвязать с подтверждением,
  тумблер «показывать, что я в Доте», **«Гандолиум постит карточки в»** —
  список групп с тумблером `compendium_enabled` для создателя
  (`chatApi.update`), у остальных «меняет создатель» — решение хозяина
  15.12 «оставляем тумблер группы и просто показать список»; заставка:
  тумблер «играть при входе» (= `gandolium.introOff`), громкость
  (`gandolium.introVolume`), «Посмотреть сейчас» → `playIntro` в Main:
  флаг `sessionStorage gandolium.introOnce` + событие `gandola-play-intro`,
  `useCompendiumLogic` ловит оба — ролик один раз, флаг «отключить» не
  трогается); Уведомления (`services/prefs.ts` `gandola-notify`
  {system, sound} — `useChatLogic` гейтит звук и `showChatNotification`,
  по умолчанию оба включены = прежнее поведение; разрешение Notification;
  список замьюченных чатов из `mutedChats` с «Включить»); Оформление
  (карточки тем Lagoon/Neo, цвета Neo, тумблер «Новый интерфейс» ВКЛ →
  `applyUi("classic")`); Звук и устройства (`gandola-devices`
  {mic, cam, speaker}: `webrtc._getMedia` берёт микрофон/камеру из
  настроек с фолбэком на обычный запрос, VideoCall стартует селекты с
  них и ЗАПИСЫВАЕТ выбор в звонке туда же — теперь выбор помнится между
  звонками; проверка микрофона — AnalyserNode-полоса); Горячие клавиши
  (статичный список того, что реально есть); Обновления (версия, статус
  автообновления своей подпиской `onUpdateStatus`, «Проверить сейчас»
  через событие `gandola-check-updates`, «Установить» при ready,
  раскрывающийся список всех версий CHANGELOG); Нашёл баг
  (`useBugReport`). Строительные блоки — `v2/settingsShared.tsx` (H2,
  Label, Hint, Card, Toggle/Switch role=switch, EditField, inputStyle),
  разделы кроме Профиля и Dota — `v2/settingsSections.tsx`.
  **Вход v2**: `v2/V2Auth.tsx` (App.tsx выбирает по `useUi()` — тумблер
  работает и до входа): сетка с радиальной маской, карточка 400 px,
  вход / «Подать заявку», **экран «Заявка ждёт одобрения»**: ник, когда
  подана, статус, поле пароля + «Проверить статус» (= попытка логина:
  403 — «всё ещё ждёт», успех — внутрь), «Войти другим аккаунтом»;
  заявка помнится в `localStorage gandola-pending` и после перезапуска.
  Логика — `pages/useAuthLogic.ts` (`useAuthLogic`, `describeAuthError`
  переехал туда, Auth.tsx реэкспортирует), классический Auth.tsx —
  только разметка. Сверху тонкая drag-полоса с «✕» (у классики окно на
  экране входа не таскалось). Проверка: scratchpad `pw/settings_v2.js`
  (31 проверка: вход v2 с ошибкой пароля, заявка → пендинг → «Проверить
  статус» → перезагрузка помнит → другой аккаунт → вход; настройки:
  правка статуса, Esc в поле, Dota с группами, тумблер звука в
  localStorage, Neo через Оформление, микрофон-тест, клавиши, версия и
  changelog, баг-форма, Esc закрывает, статус в сайдбаре, карточка
  пользователя открывает настройки, «Выйти» → экран входа v2; тестовая
  заявка `zayavka_*` снимается через reject-user); `pw/shell_v2.js`
  обновлён под оверлей.
- **3.1.5 (хозяин 18.12)**: (1) чип героев у заданий — см. heroes.py;
  (2) **шрифт**: в 2.3.23 классические стеки `--font-sans/--font-mono`
  нарочно остались без Inter/JetBrains Mono — но у хозяина Inter стоял в
  системе, и старый интерфейс у него был именно в Inter → «шрифт слетел».
  Вернул Inter/JetBrains Mono в классические стеки (теперь из сборки, у
  всех одинаково) и добавил настройку `gandola-font` (`services/prefs.ts`
  `getFontPref/saveFontPref/applyFont`, класс `body.font-system` →
  system-ui/Segoe UI + Consolas, правило в конце v2.css для обоих UI;
  `applyFont()` в index.tsx): классика — кнопки Inter/Системный в меню
  шестерёнки, v2 — «Оформление → Шрифт»; (3) **третья тема `classic`
  («Discord Classic»)**: `Theme = "discord" | "neo" | "classic"`; в
  классическом UI = те же переменные, что `theme-discord` (селектор
  `:root, body.theme-discord, body.theme-classic`), в v2 — токены `CLASSIC`
  в `v2/theme.ts` (раскладка/радиусы Lagoon, цвета старого Discord:
  #36393f/#2f3136/#202225, акцент #5865f2), классические переменные НЕ
  переопределяются (v2.css трогает только `.theme-discord`), фон экрана
  входа #202225; карточка в «Оформлении», кнопка «Classic» в сайдбаре,
  rail переключает по кругу discord → neo → classic. Проверка: scratchpad
  `pw/desktop_polish.js` (16: Inter в классике, чип и панель героев в обоих
  Гандолиумах, пул с Winter Wyvern, системный шрифт из меню и из настроек
  с персистом, тема classic в v2 — `--bg-primary` #36393f и rail #202225,
  три карточки тем, возврат в Lagoon). Заставка в тестах: флаг
  `gandolium.introOff` обязан нести РЕАЛЬНЫЙ `intro_version` (берём из
  `/api/compendium/me`), иначе ролик перекрывает клики.
- `src/main/main.ts|preload.ts` — frameless окно, IPC (minimize/maximize/
  hide/quit/openExternal). В браузере всё через `window.electron?.` гарды.
- `services/api.ts` — axios + ВСЕ типы. `BASE_URL = VITE_API_URL ||
  "https://2-26-117-77.sslip.io"` — https-фолбэк обязателен (v2.1.8 сломался
  пустым секретом). `services/ws.ts` — реконнект, ping/quality, МАССИВ
  хендлеров на тип (on/off); `disconnect()` (логаут) отцепляет
  обработчики старого сокета ПЕРЕД close (`_detachAndClose`) и `_connect`
  закрывает ещё живой старый сокет — иначе onclose закрытого на «Выйти»
  сокета ставил реконнект через 1с, и вход в течение этой секунды
  открывал ВТОРОЙ сокет (каждое событие дважды, оффер звонка применялся
  дважды, peer падал; поймано сквозным тестом перелогина 02.10, 2.3.18).
  **Сторож pong** (2.3.18, как на мобилке): пинг раз в 5с, три без ответа
  (`PONG_TIMEOUT_MS`) → сокет отцепляется и переподключается сам
  (`_onClosed`, общий хвост с onclose; в лог идёт код закрытия: 1006 —
  сеть/сервер без handshake, 4001 — токен не принят). Без него ноут после
  сна / смены Wi-Fi / VPN сидел с зомби-сокетом (readyState=OPEN, ОС
  сдаётся через ~15 мин): сервер (uvicorn ws-ping 20с + таймаут 20с) его
  уже выкинул → человек у всех оффлайн, звонки/сообщения до него не
  доходят, а у него «всё нормально» — главный кандидат на «звонок не
  доходит до ОДНОГО друга» (02.10; серверный лог `[ws][call_signal]
  forward … (sockets=0)` = адресат в этот момент без живого сокета).
  `_kick` на `window.online`/`visibilitychange`: сокета нет → реконнект
  сразу без бэкоффа, есть → внеочередной пинг. `services/markers.ts` — превью служебных
  маркеров (сайдбар + уведомления) + `filePreview(name)` для файловых
  сообщений («🎤 Голосовое» для voice_*.m4a, «🖼 Фото», «🎬 Видео»). `services/theme.ts` — темы "discord" |
  "neo" (класс на body + CSS-переменные; neo с кастомными bg/accent из
  localStorage). Всё стилится через var(--*), у neo — mono-шрифт и нулевые
  радиусы (`isNeo` ветки в каждом компоненте).
- **Единый стиль «Б»** (2.3.11, выбор хозяина): (А) кнопки и служебные
  значки — ТОЛЬКО линейные иконки `components/icons.ts` (пути, одна
  иконка = одна строка) + `Icon.tsx` (`<Icon name size strokeWidth>`,
  currentColor, 24×24/1.75; `<Gas>` = фирменный ⛽ — ЭМОДЗИ через шрифт
  Twemoji, НЕ линейная иконка: линейную колонку (ушла в релиз 2.3.11)
  хозяин попросил вернуть назад на второй день, «⛽ нравился всем» —
  вернули в 2.3.12, не менять);
  системных эмодзи-кнопок больше нет и новых не заводить — добавляй
  путь в icons.ts. Превью маркеров/файлов в сайдбаре и закрепах: ведущий
  значок строки → иконка через `PREVIEW_ICONS`/`splitPreviewIcon`
  (markers.ts) + `<PreviewText>`; строки самих превью НЕ трогать — они же
  уходят в системные уведомления. Контентные эмодзи (🏆 🥇 💀 🎁 в
  карточках, реакции, пикер) остаются символами. (Б) их рисует встроенный
  шрифт **`assets/fonts/TwemojiGandola.ttf`** — COLRv1, собран
  `client/scripts/build-twemoji-font.py` из @twemoji/svg 15 через
  nanoemoji (+ cmap14 для FE0F и лигатуры без FE0F — без них Chromium
  разрывал ZWJ-цепочки типа 🏳️‍🌈 и ❤️‍🔥; HarfBuzz сам собирал, Blink нет).
  В global.css ДВЕ @font-face на один файл: «Twemoji Gandola» в общих
  стеках --font-sans/--font-mono ограничен unicode-range на
  Emoji_Presentation + компоненты (чтобы ♠♥♦♣ покерных карт, ✓ ▶ ⚠ ↩
  оставались текстом), «Twemoji Gandola Any» без ограничений — классом
  `.emoji` на распознанные последовательности (`Emoji.tsx`: EMOJI_RE по
  \p{Emoji_Presentation}/\p{Extended_Pictographic}+FE0F/тон кожи/ZWJ/
  флаги/кейкапы; `<EmojiText>` в FormattedText и превью, `<Emoji>` в
  реакциях и пикере). Иначе ❤️ (2764 FE0F — текстовый знак + селектор)
  ушёл бы в Segoe. Мобилка/PWA — системные эмодзи (не трогали).
- `pages/Main.tsx` — тайтлбар с меню режимов **chat / compendium**
  (режим НЕ сохраняется между запусками — решение хозяина 02.10: старт
  всегда в чате с пустым «Выбери чат», старый ключ localStorage
  gandola-mode стирается; раньше закрытие в Гандолиуме = заставка на всю
  при следующем запуске),
  версия приложения в шапке, WS-подписки, входящие звонки, роутинг
  Профиль/Инфо группы/Покер/Гандолиум/Чат. Клик по чату/уведомлению и
  Escape выводят из Гандолиума. **Покер — НЕ режим** (2.3.13; раньше был
  липкий глобальный режим с тем же сайдбаром, и люди «проваливались» в
  столы вместо переписки — жалоба хозяина 17.09): `pokerChats:
  Set<chatId>` на сессию (не persisted) — в каких чатах вместо переписки
  открыты столы; открывают кнопка «Столы» в шапке ChatArea
  (`onOpenPoker`), карточка `/poker_table` (событие `open-poker-table` →
  активный чат + столы, Poker сам выбирает стол по tableId) и легаси
  `set-app-mode {mode:"poker"}`; закрывают «← В чат»/«В чат»
  (`Poker.onBackToChat`) и Escape (не сбрасывая чат). Клик по чату в
  сайдбаре открывает переписку, если в этом чате столы не открывали в
  этой сессии; после перезапуска — везде переписка. **Стол + переписка**
  (2.3.14): справа от Poker колонка 380px с `<ChatArea compact>` того же
  чата (шапка без кнопок), тумблер «Переписка» в шапке стола
  (`chatColumn`/`onToggleChatColumn`, localStorage
  `gandola-poker-chat-column`, дефолт вкл). **Значок стола в сайдбаре**:
  `pokerApi.active()` → `GET /api/poker/active` ({chat_id: lobby|playing}
  по чатам юзера) при коннекте + рефетч на любой `poker_table_*`; иконка
  `cards` у имени чата (оранжевая = играют). **«Перейти сюда»** (2.3.15) в
  плашке созвона, когда состав содержит нас самих: вторым входом тем же
  user_id войти нельзя (mesh ключуется юзером), поэтому `takeOverCall`
  сперва шлёт `call_end` (сервер выкидывает юзера из состава и кладёт
  трубку на том устройстве), ждёт состав без себя до 3с и зовёт
  `joinOngoingCall`. Пустой состав = звонок кончился, входить некуда.
- `ChatArea.tsx` (большой) — переписка: маркеры контента → карточки:
  `/poker_table N`, `/dota_call` (ready-лист по WS, запуск
  `steam://rungameid/570`, золотая при comp_max_level≥10 отправителя),
  `/quest_card {json}` (QuestCardMsg: цвета рассчитаны на 4 комбинации
  тема×своё/чужое — своё сообщение = цветной пузырь!), `/call_record ...`.
  Реакции, реплаи, эдит (execCommand-форматирование), пересылка, поиск,
  мозаика медиагрупп, уведомления с markerPreview, цвет ника+⛽ из
  косметики (по chat.members). Аудио-вложения (voice_*.m4a с телефона и
  любое аудио по расширению; webm нарочно нет — с телефона это видео) —
  `VoicePlayer.tsx`: play/pause, перемотка, 1×/1,5×/2×, одно играет разом,
  цвета через currentColor пузыря (обе темы, свой/чужой без своей
  палитры), duration=Infinity у стримящегося m4a → «–:––» до честного
  значения. **Видео** (mp4/mov/m4v/webm/mkv/3gp, `isVideo`) —
  `VideoPlayer.tsx`: штатный `<video controls preload=metadata>` в пузыре,
  ≤420×320 по реальному соотношению сторон (вертикальные — по высоте),
  одно играет разом, ошибка → ссылка «открыть»; у ожидающего вложения
  превью — первый кадр `<video muted>`; клиентский лимит 50 МБ видео /
  10 МБ прочее (как на сервере). Тайные ачивки (`cat==="secret"` у items) — золотые: рамка,
  🔓, заголовок «ТАЙНОЕ ОТКРЫТО», когда все пункты тайные; в полках
  Гандолиума (трофеи + чипы чужих) — золотые целиком (фон/рамка/свечение/
  метка «ТАЙНОЕ»), на мобилке то же.
- `CompendiumPage.tsx` — тизер-оверлей (каждый вход, loop, чек-бокс
  «отключить заставку» = localStorage gandolium.introOff — хранится JSON
  `{"v": intro_version}` (старое "1" = флаг от ПРЕЖНЕГО ролика: снимается,
  заставка играет раз — 2.3.16 привёз новый ролик), `reconcileIntro` в
  load(): отпечаток с сервера другой → флаг стирается и ролик играет
  снова; play-эффект зависит и от src (смена `?v=` на лету перезагружает
  `<video>` в паузе); src ролика несёт `?v=<отпечаток>` (последний известный —
  localStorage gandolium.introVersion), чтобы HTTP-кэш Electron не
  подсунул старый файл; по умолчанию показывается; **громкость** —
  ползунок на оверлее, localStorage gandolium.introVolume, по умолчанию
  0.5 — просьба хозяина 02.10 после запуска приложения прямо в Гандолиум:
  режим запоминается, и ролик на всю бил по ушам), шапка уровня/газа (на потолке «МАКС ·
  30-й уровень»; в октябре — `<HalloweenDecor>`: SVG-паутина в углах +
  паук на нити поверх шапки, 🎃 у сезона, по `/me.theme === "halloween"`;
  в декабре — «рождество 🎄» у сезона и `<XmasDecor>` той же панелью:
  адвент-календарь 11×3 (🎁 день с каткой, ⭐ с победой, сегодня обведено)
  + 14 снежинок CSS-анимацией из `/me.advent` по `/me.theme === "xmas"`,
  сугроб `<Snowdrift>` (SVG-волны по низу панели) и гирлянда
  `<XmasGarland>` поверх шапки Гандолиума (провод SVG на всю ширину +
  лампочки div'ами в процентах, мигают по очереди; хозяин 01.12 «ещё
  гирлянд и сугробов», потом «чуть больше»: гирлянды ещё в заголовках
  секций заданий (`QuestGroup xmas`), снежные шапки `<SnowCap>` по верху
  шапки прогресса, и гирлянда над списком чатов в `Sidebar.tsx` —
  там по ЧАСАМ КЛИЕНТА (`DECEMBER = getMonth() === 11`), сервер не
  нужен; `xmas`-флаг в CompendiumPage объявлять ПОСЛЕ `useState(data)` —
  до него ловили TDZ «Cannot access before initialization» на старте);
  в ноябре — «недрочабрь 🍆» у сезона и `<NonutDecor>` панелью над шапкой
  прогресса: «ДЕРЖИШЬСЯ N дней» + календарь 10×3 с ✕ по дням срыва,
  сегодня залит акцентом, будущие дни приглушены — данные из
  `/me.abstinence`, по `/me.theme === "nonut"`),
  вкладки ЗАДАНИЯ/СЕЗОН/ТРОФЕИ/КОСМЕТИКА (косметика: палитра 2, рамка
  legend, значок-эмодзи, свечение, обводка, свой титул, звезда — с замками
  по уровню), обновление по WS `/quest_card` и в полночь МСК, клик по
  вкладке = рефетч, ошибка сезона ≠ «никто не привязал».
- `ProfilePage.tsx` — профиль+редакт, секция DOTA 2 (привязка/обновить/
  отвязать, бейдж звания, подсказка про «общедоступную статистику» только
  своему), рамка/титул/значок косметики, админ-чистка сообщений; в СВОЁМ
  профиле — секция «МОБИЛЬНАЯ ВЕРСИЯ»: QR на `${BASE_URL}/apk` (зеркало
  свежего APK на нашем VPS; подпись «релиз · дата · размер» — с
  `${BASE_URL}/apk/info`, 404 = «сборка готовится», сетевой сбой тоже
  показывается, а не молчит) + QR на PWA `${BASE_URL}/app/`. QR всегда
  чёрный-на-белом в обеих темах.
- `DotaRankBadge.tsx` (медали Рекрут…Титан, tier=rank_tier//10, звёзды %10),
  `cosmetics.tsx` (тип `CosUser` = любой объект с comp_*; nameColor/
  CompBadge (эмодзи из comp_extra или ⛽)/CompStar/titleOf (свой титул
  поверх заработанного)/CompTitle/glowStyle (textShadow ника)/bubbleStyle
  (inset-обводка пузыря — ChatArea обе темы)/frameStyle+frameClass;
  рамки animated и legend — классы comp-frame-* в global.css),
  `HalloweenDecor.tsx` (паутина/паук, генерируется кодом — 7 нитей, 5
  провисающих колец quadratic-кривыми; референс одобрен хозяином 30.09;
  копия на react-native-svg в мобилке), `CardBack.tsx` (рубашки карт по
  имени: `CardBackFace`/`hasCardBack`; Poker.tsx `CardView back=` для
  закрытых карт соперника, превью в косметике), `PokerAssistPanel.tsx` +
  `pokerAssist.ts` (шпаргалка комбинаций + pot odds/ауты 4-2, чистая логика
  с юнит-тестами), `Poker.tsx`, `VideoCall.tsx` (mesh ≤7, шаринг экрана;
  `services/webrtc.ts` открывает screen-peer и ОПОЗДАВШЕМУ участнику —
  при создании webcam-peer'а, если `localScreenStream` активен).
  **Плитки звонка (2.3.22, просьба хозяина 15.12)**: у каждой плитки
  кнопки `TileTools` — «на всё приложение» (`fill`: плитка во всю область
  звонка с `object-fit: contain`, остальные колонкой 200 px справа,
  координаты от размера сетки через ResizeObserver, `absTile` сбрасывает
  min 280×210 базового стиля) и «на весь экран» (`fill` +
  `requestFullscreen()` оверлея — HTML-fullscreen, Electron сам уводит
  окно в полноэкранный режим, IPC не нужен; в headless-Playwright
  Chromium на Esc сам НЕ выходит — поэтому Esc обрабатываем сами:
  capture-слушатель на window глотает событие (иначе Escape-хендлер
  Main закрывал чат под звонком) и зовёт `exitFullscreen`; второй Esc
  снимает `fill`). Клик по маленькой плитке делает её главной; выход из
  звонка/сворачивание снимают полный экран. Кнопка «Свернуть» — 120×38 с
  подписью (была 40×24, «не попадаешь»). Плашка свёрнутого звонка
  (`callMiniPos` в localStorage) зажимается в окно `clampMini` при
  восстановлении, сворачивании и на resize — раньше после большого окна
  восстанавливалась за краем. Проверка: scratchpad `pw/call_fill.js`
  (два контекста, 17 проверок).
  **`webrtcService.init()` перевешивает WS-подписки (call_signal/call_end/
  call_active, off перед on) при КАЖДОМ вызове** — Main зовёт его на каждом
  входе, а `wsService.disconnect()` на «Выйти» стирает все хендлеры
  (грабля №20). До 2.3.18 гард `_initialized` пропускал повтор: после
  «Выйти → Войти» без перезапуска сервис был глухим — в баг-репорте
  хозяина 02.10 («звонок не доходит до друга») ws.ts писал `ws ←
  call_signal signal=answer`, а строк `[WebRTC] signal IN ←` не было ни
  одной; свои звонки висели в «подключении» (ансвер не применялся),
  входящие после «Принять» не получали ответа. Однократным остаётся
  только слушатель `window.online`. Проверка: scratchpad
  `pw/call_relogin.js` (gandola выходит/входит, Костян звонит — ICE
  connected у обоих; на коде до правки у gandola нет signal IN).
  **Диагностика пути звонка** (2.3.18, для «не доходит до одного друга»):
  `signalKind`/`candKind` — в логах `signal out/IN` у кандидатов тип
  host/srflx/relay + udp/tcp (relay = через TURN; ни одного relay у
  человека = TURN ему недоступен), `_logSelectedPath` на ICE connected —
  `[WebRTC] webcam path to N: local=srflx/udp ↔ remote=relay/udp`
  (getStats → transport.selectedCandidatePairId → кандидаты). То же на
  мобилке (`candKind`/`logSelectedPath`, `[webrtc] candidate out/in`,
  `path to N`). ICE-серверы: Google/Cloudflare STUN, наш coturn
  `turn:2.26.117.77:3478` по UDP **и по TCP (`?transport=tcp`, 2.3.18)** —
  для сетей, где режут UDP; на VPS для этого ufw обязан пускать 3478/tcp
  и в turnserver.conf не должно быть `no-tcp` (проверить руками, конфига
  в репо нет — грабля №9); плюс публичный openrelay.metered.ca:80
  (ненадёжный фолбэк, может быть мёртв). Учётка TURN статическая
  (`gandola`/`gandolapass`) в обоих клиентах.
  **Камера, включённая ПОСЛЕ начала звонка, не доходила** (баг-репорт
  хозяина 16.12 на тестовой 3.1.1: комп → комп и комп → телефон; на
  выпущенной 2.3.21 воспроизводится так же — баг старый, починен в 3.1.1,
  `services/webrtc.ts`). Причина: при старте без камеры инициатор клал в
  оффер пустую видео-линию `addTransceiver("video")` БЕЗ `streams` — у
  дорожки не было msid, и собеседнику она приезжала «сиротой»
  (`event.streams` пуст), simple-peer такие молча пропускает (мобилка это
  знала и лечила у себя, десктоп — нет); респондер же заводил СВОЙ
  транссивер, который не попадал ни в один оффер и оставался
  несогласованным — `enableVideo` звал `negotiate()`, инициатор
  переофферивал, но линия респондера так и не ассоциировалась. Теперь:
  инициатор добавляет линию с `streams: [localStream]`, респондер ничего
  не добавляет; `enableVideo` на каждом peer'е берёт согласованную линию
  (свою или из оффера собеседника — `mid != null`, receiver video, sender
  без дорожки), `sender.setStreams(localStream)` + `replaceTrack`,
  `direction = "sendrecv"`, и если `currentDirection` не шлёт
  (null/recvonly/inactive) — `peer.negotiate()` (у респондера simple-peer
  шлёт `renegotiate`, инициатор переофферивает, ответ несёт msid). На
  приёме дорожка добавляется в УЖЕ известный поток — события `stream` нет,
  поэтому `peer.on("track")` → `onTrack` → VideoCall поднимает `rev` у
  плитки и перецепляет `srcObject`. Лог `[WebRTC] enableVideo → N:
  mid=… currentDirection=… replaceTrack|renegotiate`. Проверка: scratchpad
  `pw/call_cam.js classic|v2` (комп ↔ комп: включение после старта в обе
  стороны и повторное) и `pw/call_cam_phone.js` (PWA на :8000/app
  звонит в ЛС — в группе с телефона звонок начать нельзя, только войти;
  десктоп включает камеру → у телефона `<video>` с кадрами, телефон
  включает → у десктопа). PWA для теста: `mobile/npm ci`, `expo export -p
  web`, симлинк `server/web`, перезапуск uvicorn.
  **Хвост фикса — 3.1.2 (хозяин 16.12 «меня не слышат, пока не включу
  камеру», сразу после публикации 3.1.1)**: раз в потоке собеседника видео-
  дорожка есть с самого начала (пустая, `muted`, без кадров), `<video>` со
  звуком ждёт первый кадр и до него не стартует вовсе — ни картинки, ни
  звука (замер: `inbound-rtp` audio пакеты идут, `totalAudioEnergy` 0,
  элемент `paused`, readyState 0; на 2.3.21 дорожки не было, поэтому
  играло). Теперь плитка `RemoteVideo` = `<video muted>` для картинки +
  `HiddenAudio` (`<audio>`, на видео-дорожку не смотрит) для звука; то же в
  PWA-стабе `mobile/web-stubs/react-native-webrtc.js`: `RTCView` рисует
  `<span>` с `<video muted>` + `<audio>` (кроме локального превью) — иначе
  iPhone/браузер не слышали бы десктоп 3.1.1 до его камеры (нативный
  Android звучит сам, его не касается). Громкость/deafen — на `<audio>`.
  Проверка: scratchpad `pw/call_audio.js A|B` (замер входящего звука по
  getStats до любой камеры в обе стороны; на 5175 = сборка 2.3.21 как
  эталон), `pw/call_cam_phone.js` (теперь и звук до камеры в обе стороны).
  Урок: любой `<video>` с удалённым потоком, где видео может быть пустым,
  обязан быть `muted`, а звук — отдельным `<audio>`.
  **Совместимость со старыми версиями (хозяин 16.12: «третий на старой
  версии не слышал нас», «проверь старую ↔ новую»)**: у 2.3.21 тот же
  `<video>` со звуком, и пустая видео-линия от НОВОГО инициатора глушила
  его до камеры (проверено матрицей old/new × роли, сборка 2.3.21 на
  :5175 из worktree `scratchpad/wt2321`). Поэтому вместо пустого sender'а
  — **заглушка `_dummyVideoTrack()`**: чёрный холст 16×16,
  `captureStream(2)` + перекраска по таймеру 500мс (кадр снимается только
  при перерисовке), `addTransceiver(dummy, {streams})` у инициатора и
  `replaceTrack(dummy)` в `disableVideo` вместо null; у собеседника
  аватарка всё равно по `video_status`, трафик — единицы кбит/с;
  гасится в `_stopDummy()` при завершении. Плюс **подхват дорожек-сирот**
  (`pc.addEventListener("track")` с пустым `event.streams` — так шлёт
  камеру десктоп ≤3.1.1): докладываем в известный поток собеседника
  (`remoteStreams`) и зовём `onTrack` — камера со старой версии видна. НЕ
  чинится с нашей стороны: старый клиент в роли РЕСПОНДЕРА включает
  камеру — его транссивер не ассоциируется ни с какой линией (пробовал
  добавлять recvonly-линию по `renegotiate` — не помогло, убрал); у
  старых ↔ старых это тоже не работало, лечится их обновлением. Тесты «видит
  камеру» считают `videoWidth > 100` (заглушка 16×16 — не камера).
  Матрица: `BASE_A=… BASE_B=… node pw/call_audio.js A|B` (звук до камеры
  в обе стороны, камеры, звук после); телефон: `pw/call_cam_phone.js`
  (телефон звонит) и `pw/call_cam_phone2.js` (десктоп звонит в ЛС,
  телефон принимает).
  **Цвета Neo в v2 не применялись** (хозяин 16.12): `useV2Theme`
  пересчитывал палитру только по смене id темы, а `saveNeoColors` шлёт
  тот же id → `services/theme.ts subscribeTheme(l)` и пересчёт
  `v2Theme(getTheme())` на каждое уведомление. Тест `pw/neo_colors.js`.
  **Висяки прозвона** (17.09, «не всегда получается зайти через
  Присоединиться»): `peerMeta {initiator, remoteSdp}` на webcam-peer;
  наш инициаторский peer без SDP той стороны через 5с после call_active с
  этим юзером пересобирается по tie-break'у (при обычном приёме ансвер
  приходит СРАЗУ за call_active — сервер шлёт состав ДО пересылки сигнала);
  чужой оффер в наш неотвеченный оффер → уступаем responder'ом; ансвер/
  кандидат без peer'а — дроп (responder под них блокировал tie-break);
  pending-сигналы несут chat_id — `discardPending` на «Отклонить» и на
  пустой call_active, flush применяет ТОЛЬКО сигналы текущего чата и
  только если среди них есть оффер; close/error СТАРОГО peer'а
  игнорируются, если слот уже занят новым (simple-peer шлёт close
  микротаской ПОСЛЕ map.set — раньше удалял НОВЫЙ peer и играл отбой),
  пересборка помечена `silentPeers`; при пересборке webcam-peer'а сносится
  и наш screen-peer к этому юзеру (иначе гард «уже есть» не открыл бы ему
  свежий, и опоздавший не видел экрана). **Смена микрофона** —
  `switchMicrophone`: «По умолчанию» = audio:true, виртуальные id
  default/communications в списке нет и не запрашиваются (на Windows после
  смены устройства «default» давал немой трек), новый трек ждём
  live/unmute до 4с и только потом гасим старый (неудача — остаёмся на
  прежнем + строка ошибки), мьют переносится, `micEpoch` перезапускает
  анализатор «говорю» (MediaStreamSource привязан к дорожке на момент
  создания — после replaceTrack ободок гас навсегда), список устройств
  обновляется по devicechange; выдернули выбранный микрофон → сами
  переходим на «По умолчанию» (иначе контролируемый select показывал
  его, а дорожка была мертва и повторный выбор onChange не давал).
  Остальное:
  `Sidebar.tsx` (чаты, поиск, создание, unread, превью маркеров, настройки
  тем, admin-заявки), `MemberList.tsx`, `GroupInfoPage.tsx` (описание,
  админы, тумблер Гандолиума), `FormattedText.tsx` (маркдаун+спойлеры).
- **Typecheck**: `npx tsc -p tsconfig.json` шумит предсуществующим
  `import.meta.env`/VideoCall — НЕ чинить, фильтровать. Правда — `npx vite
  build`. Сборка релиза: `npm run dist` (electron-builder, releaseType
  draft).

## Мобилка/PWA (`mobile/`, Expo SDK 57 + RN 0.86, новая архитектура)

Один код на Android-натив и веб-PWA (iPhone: Добавить на экран «Домой» с
`https://…/app/`). metro.config подменяет нативные модули (webrtc, notifee,
incall-manager, expo-media-library) веб-стабами (webrtc-стаб мапит на
браузерный WebRTC — звонки в PWA работают; media-library-стаб — потому что
с SDK 54+ его индекс на вебе требует нативный модуль ПРИ ИМПОРТЕ, и PWA
падала белым экраном ещё до логина; «Сохранить» фото в PWA = открыть в
новой вкладке).
**Стек 0.9.0 (SDK 57, 18.09)**: RN 0.86 — ТОЛЬКО новая архитектура (legacy
снята в RN 0.82), edge-to-edge принудительно (окно под клавиатуру больше
НЕ ужимается — adjustResize при setDecorFitsSystemWindows(false)
игнорируется, а штатный `KeyboardAvoidingView` на Android БЕСПОЛЕЗЕН:
RN шлёт keyboardDidShow с `screenY` по видимой рамке окна, которая тут не
меняется, и KAV считает перекрытие нулевым — клавиатура накрывала поле
ввода целиком в 0.9.0–0.9.2 (грабля №17). Лечение —
`components/KeyboardInset.tsx` вокруг RootNavigator в App.tsx: эмуляция
adjustResize, всё приложение ужимается над клавиатурой, как на старых
сборках; высота — `useAnimatedKeyboard` из reanimated (нативный слушатель
инсета ime() на decorView, покадрово, панель функций/подсказок клавиатуры
входит — она часть окна IME) с ОБОИМИ флагами translucent (иначе
reanimated дописывает отступы системных полос корню Activity — двойной
статус-бар) минус `useSafeAreaInsets().bottom` (высота там от нижнего края
экрана; safe-area ime() не включает). Натив reanimated в сборке есть —
едет по OTA; хук deprecated в пользу react-native-keyboard-controller,
тот потребует нового APK. Нижний инсет системной полосы — у BottomTabs и
у футера MediaViewer); React 19; expo-av УДАЛЁН —
звук через **expo-audio** (`services/voiceRecorder.ts`: рекордер создаём
ИМПЕРАТИВНО, свежий объект на каждую запись — хук useAudioRecorder даёт
один на экран, а упавший prepare делает объект одноразовым; конструктору
нужны ПЛОСКИЕ опции платформы, раскладываем пресет сами; `VoiceMessage` —
`createAudioPlayer` по тапу + `playbackStatusUpdate`, после `didJustFinish`
перед play обязателен `seekTo(0)`; рингтон в CallContext — тот же плеер,
`seekTo(0)+play` раз в 5с), видео через **expo-video** (`VideoMessage`:
`useVideoPlayer` в дочернем компоненте, монтируется по тапу,
`surfaceType="textureView"` — SurfaceView не режется скруглением пузыря,
соотношение сторон из `sourceLoad`/`videoTrack`; в вебе дорожек нет — 16:9
contain). expo-file-system — новый API (`File`/`Paths`;
`File.downloadFileAsync` не перезаписывает — старую копию удалять).
react-navigation 7: `navigate` больше НЕ возвращается к экрану глубже в
стеке (только к текущему) — в `navigationRef.navigateToChat` и
`ChatsSidebar` вложенные params несут `pop: true`, поиск по сообщениям
ходит `navigation.popTo(...)` (иначе Chat пушился поверх Chat); тема
контейнера обязана содержать `fonts` (берём из DarkTheme); форма
`navigate({name, params})` deprecated — `navigate("Main", {...})`.
**Загрузка файлов — ТОЛЬКО XMLHttpRequest** (`api.ts uploadFile`): с SDK 54+
глобальный `fetch` подменён своим (`expo/winter`, `install('fetch', …)`), а он
понимает лишь строки, Blob и File — RN-часть `{uri, name, type}` отвергает
с «Unsupported FormDataPart implementation» (так в 0.9.0 отвалились
голосовые) и вдобавок собирает всё тело в памяти JS. XHR у RN свой,
нативный NetworkingModule стримит файл с диска; `FormData` Expo только
дополняет (append/entries поверх `_parts`), `getParts()` цел. Не
«упрощать» обратно на fetch. **Аватары (свой и группы) до 14.12 остались
на fetch** и падали той же ошибкой («не могу поставить аву с телефона»,
хозяин 14.12) — переведены на общий `xhrUpload<T>` (CHANGELOG_ID
2026-12-14). Любой НОВЫЙ multipart на мобилке — только через него.
Типы react-native-webrtc 124.0.8 в пакете битые (lib/typescript ссылается
на vendor/event-target-shim, которого там нет — tsc «не видит»
addEventListener): `scripts/patch-webrtc-types.js` в postinstall
докладывает d.ts из src (только для tsc, сборке всё равно). `npx expo
install` здесь НЕ работает (api.expo.dev закрыт прокси, «Host not i…») —
матрицу версий берём из `npm pack expo@57` → `bundledNativeModules.json`.
**Новый интерфейс мобилки (v2, 18.12 — хозяин «давай упоминания и
мобилка», план в 4 PR: каркас → переписка → Гандолиум → уведомления)**:
тумблер «Новый интерфейс» (`services/ui.ts`, ключ `gandola.ui`, читается
до первого рендера; тумблер в Settings и строкой в классическом «Я»),
код `src/v2/` — порт десктопного v2 на RN: `theme.ts` (Lagoon/Neo),
`classicTheme.ts` (при v2 тема «Discord» для классических экранов =
палитра Lagoon через ThemeProvider — переписка/Гандолиум/покер сидят в
одной палитре с оболочкой), `iconPaths.ts` (КОПИЯ десктопных
`ICON_PATHS` — править оба) + `Icon.tsx`, `primitives.tsx`,
`shellStore.ts` (бейдж непрочитанных из useChats, полоса газа из
`/compendium/me`), `V2TabBar`, `V2Header`, `V2ChatsPane`/`V2ChatRow`
(чипы Все/Непрочит./@ мне/Группы/ЛС, заявки админу на месте, FAB),
`V2MeScreen` (карточка профиля с правкой шторкой, уровень/газ/место,
невидимка, меню настроек) + `V2ProfileSubScreens` (Steam, пароль —
классические секции, экспортированы из MyProfileScreen). Ловушка: после
тумблера стек «Я» остаётся на Settings — MyProfile под ним уже новый.
**Переписка v2 (PR 2)**: ChatScreen НЕ дублируется — логика одна, ветки
`v2 ? … : …` в разметке (шапка, плашка созвона, закреп, пузырь,
композер); компоненты `src/v2/chat/`: `V2ChatHeader` (аватар чата,
подзаголовок печатает/в сети/участников/в созвоне, кнопки поиск · bell ·
cards · phone с a11y-подписями), `V2Bubble` (плотная лента: `first` =
другой автор / >5 мин / после карточки — аватар 28 и `Nick` с косметикой
(members теперь `UserOut[]` из chatApi.list) только у первого, пузырь
≤82%, свои справа цветом `mine`, цитата через `markerPreview`),
`V2ChatBars` (`V2LiveBar`, `V2PinBar` «ЗАКРЕП N ИЗ 20», `V2ComposeContext`
ответ/правка, `V2MentionChips`, `V2AttachChips` с иконками,
`V2Notice` запись/ошибка микрофона, `V2Composer` — «+», поле-пилюля,
⏰ в Заметках, send/mic). Мини-бар свёрнутого звонка (CallContext) в v2 —
LIVE-полоса с микрофоном/развернуть/завершить. Карточки (quest/poll/
poker/call/reminder) пока классические в палитре Lagoon. Проверка:
scratchpad `pw/mobile_v2_chat.js` (21: шапка, серия с одним аватаром,
своё справа, ответ с цитатой, чипы «@», вложения, закреп создателем и
плашка у второго по WS, открепить, звук чата, LIVE-полоса ЛС и её
исчезновение, ⏰ в Заметках, Neo, классика нетронута). Ловушка тестов:
список чатов остаётся смонтирован под экраном чата — превью последнего
сообщения совпадает с текстом, фильтровать по `width > 0`; init-скрипт
Playwright не сериализует замыкания — тему передавать аргументом.
**Гандолиум v2 (PR 3)**: CompendiumScreen один — при v2 отдельная ветка
`if (v2) return …` с теми же данными и обработчиками (load/loadArchive/
toggleUser/betsTick); компоненты `src/v2/gandolium/`: `V2GShell`
(`V2GHeader` — ⛽ Гандолиум + чип сезона с эмодзи темы, аватар с пиллом
уровня, строка «газ · место · побед/каток · тема», полоса
level_progress/level_target (МАКС на потолке), медаль; `V2GTabs` 4
раздела Задания/Сезон/Ставки/Коллекция + Ёлка в декабре и январе с
бейджем невыполненных ежедневок; `V2GGroupTitle`, `V2GTask`),
`V2GQuests` (чипы Все/Дневные n/5/Недельные n/7/Сезон/Командные/Анти +
«скрыть выполненные», панель адвента/недрочабря, баннер ёлки, группы с
«весь пул»), `V2GSeason` (`V2GPrize`, таблица с `Nick` и полкой по тапу,
архив раскрывающимся блоком — грузится при открытии), `V2GBets`
(кошелёк + «Поставить» → шторка-конструктор: цель чипами, линии сеткой
×2/×4, стороны/серия, пресеты суммы + поле, «Поставить N ⛽ · выигрыш»,
ВА-БАНК; открытые и мои последние), `V2GCollection` (трофеи плитками
2 колонки, BingoGrid, классический CosmeticsTab в панели). **Логика
ставок вынесена в `useBetsLogic(refreshTick)`** (экспорт из
CompendiumScreen, классический BetsTab деструктурирует), `betOutcome`,
`TrophyChip`/`CosmeticsTab`/`seasonName` экспортированы. Проверка:
scratchpad `pw/mobile_v2_gandolium.js` (28: шапка, чип сезона, пилл
уровня, 5 вкладок, фильтр и весь пул, скрыть выполненные, таблица с
полкой и архив, ставка на Костяна 20⛽ через шторку, коллекция, ёлка,
Neo, классика). Ловушка: экран Чатов остаётся смонтирован под табом —
чипы с одинаковыми подписями («Все») ловить `.last()`.
Проверка: scratchpad `pw/mobile_v2.js` (35 проверок: тумблер, таб-бар с
бейджем, фильтры, Lagoon у классического чата, «Я» с правкой статуса и
подэкранами, Neo, заявка у админа, персистентность, обратно в классику,
широкий экран), `pw/mv2_shot_gandolium.js`.
Табы: ЧАТЫ / ГАНДОЛИУМ / Я. Экраны: chats/* (ChatScreen рендерит маркеры
карточек, PokerScreen — закрытые карты соперника с его рубашкой через
`components/CardBack.tsx`), compendium/CompendiumScreen (полный: задания с
пулами, сезон, трофеи, косметика — включая октябрьскую 13–30 с замками;
шапка в октябре с `components/HalloweenDecor` на react-native-svg, в
декабре — блок `components/XmasDecor` (адвент-календарь: 🎁/⭐ по дням,
снежинки статикой, сугроб и снежная шапка на react-native-svg) по
`/me.advent`, гирлянда `XmasGarland` под AppBar Гандолиума и в заголовках
секций, плюс в `ChatsListPane` под шапкой списка чатов по часам телефона
(`DECEMBER`); в
ноябре — блок `components/NonutDecor` («Держишься N дней» + календарь
срывов, как на десктопе) над шапкой прогресса; «МАКС ·
30» на потолке; значок-эмодзи/⭐/свой титул в таблице сезона и в
OtherProfileScreen), profile/* (MyProfile — секция DOTA 2 с
привязкой Steam, DotaRankBadge). **Широкий экран** (`useIsWide`, ≥900px:
PWA в браузере на компе, планшет в ландшафте): `MainTabs` рисует ряд —
слева `navigation/ChatsSidebar` (постоянный список чатов, ходит по
навигации через `navigationRef` как тап по пушу, подсвечивает открытый
чат по текущему маршруту), справа табы. Список вынесен в
`screens/chats/ChatsListPane` (телефон использует его как экран
ChatsList; на широком ChatsList — заглушка «выбери чат слева», корень
стека для «назад»). Обёртка одна в обоих режимах, колонка — первый
ребёнок с ключом: смена ширины НЕ перемонтирует навигатор (проверено
Playwright: ресайз 1280→400 сохраняет открытый чат). Локальная прогонка
PWA: сид `scratchpad/seed_pwa.py`, uvicorn на 8000 + симлинк
`server/web → mobile/dist` (`server/web/` в .gitignore с 22.09 — на VPS
там лежит раскатанный бандл), `scratchpad/pw/shot_pwa.js`
(playwright из глобальных модулей: `NODE_PATH=$(npm root -g)`). PWA-обвязка: public/manifest.webmanifest +
icon-192/512 + статические apple-теги инжектятся постбилдом в index.html
(scripts/postbuild-web.js) — НЕ полагаться на рантайм-инжект webPwa.ts.
sw.js без кэша (нарочно). Пуши: Expo (native) + **Web Push для PWA**
(services/webPush.ts: включение — кнопкой «Уведомления» в профиле, iOS
требует жест; на старте молчаливая переподписка). ws.ts: pong-надзор (3
безответных пинга → close → реконнект) + мгновенный реконнект на AppState
active/visibilitychange — иначе после разворота телефона сокет «полумёртв».
Звонки (CallContext.tsx + webrtc.ts, UI = модалка НАД навигатором): камера
по умолчанию ВЫКЛ (аудио-старт; enableCamera лениво берёт камеру и делает
addTrack+ренегосиацию через negotiationneeded, disableCamera глушит железо
через replaceTrack(null)+stop); «назад» СВОРАЧИВАЕТ звонок (мини-бар
сверху, тап=развернуть), НЕ кладёт трубку; RemoteTile рендерит RTCView
только В ВЕБЕ (там это <video> с ЗВУКОМ — иначе собеседник без камеры нем
в PWA); на НАТИВЕ при выключенном видео вьюху не держим: RTCView —
SurfaceView, он рисуется ПОВЕРХ обычных вьюх, и аватарка-оверлей не
перекрывала застывший последний кадр («выключил камеру на компе — на
телефоне стоп-кадр»), аватар — оверлеем; дорожки без потока (десктопный transceiver без
msid) докладываются в remoteStreams-карту — без этого вебка с компа не
появлялась; webrtc.init перевешивает WS-хендлеры каждый раз (логаут
стирает их — иначе после перелогина звонки мертвы); звонит только на
offer + членство в activeCalls-реестре (сброс на _ws_open); входящий
гаснет сам через 20с (локально, deps по chatId — подгрузка имени не
рестартует таймер/звук); рингтон мягкий «как на компе» — сигнал/5с + один
импульс вибрации, volume 0.6; activeCalls (chat_id→[user_id]) в
CallContext по call_active (дедуп по составу), в ChatScreen плашка
«В созвоне: имена» (тап/кнопка = joinOngoing → call_join; свой звонок =
развернуть). joinOngoing/joinCall флашат очередь накопленных сигналов
(_flushPending — иначе оффер звонившего завис бы навсегда) + сторожок
12с на мёртвый join; startCall защищён от повторного входа при свёрнутом
звонке (иначе утечка микрофона). RTCView в RemoteTile С KEY ПО
ВИДЕОДОРОЖКЕ — натив привязывает дорожку один раз при streamURL, без
ремаунта поздняя камера = чёрная плитка. `signal.renegotiate` от
десктопного респондера → добавить recvonly-видеотранссивер + оффер
(иначе его вебка не доедет в звонке, начатом с телефона). Мини-бар
свёрнутого звонка — В ПОТОКЕ над навигатором (сдвигает приложение вниз;
оверлей накрывал шапки экранов наглухо).
**Живучесть звонка** (16.09, webrtc.ts): раньше ICE `failed` = участник
выкинут навсегда — смена сети (Wi-Fi ↔ LTE, VPN) на любой стороне убивала
звонок. Теперь роли из tie-break'а: `initiators` — кто офферил, тот и
рестартит ICE (как simple-peer на десктопе; респондер ждёт чужой оффер).
`disconnected` → через 2с оффер с `iceRestart: true` (если не ожило
само), `failed` → рестарт сразу + сторож `_armFailWatch` (20с инициатор /
30с респондер, чтобы не офферить навстречу) → `_createPeer(uid, true)`
свежим оффером в ЛЮБОЙ роли: десктопный simple-peer на failed сам себя
уничтожает и пару не восстанавливает, а новый оффер принимает как обычный
входящий (createIfMissing). Оффер на наш «мёртвый» (failed) peer тоже
принимаем свежим соединением. Глейр: респондер откатывает свой оффер
(`rollback`), инициатор чужой отбрасывает. Сигналы одного собеседника
применяются строго по очереди (`chains` — кандидат после нового оффера
иначе ложился на старое описание). `have-local-offer` при восстановлении
= ответ потерялся → оффер шлём ещё раз. **Исходящие сигналы при закрытом
сокете** — в `outbox` (≤60), доотправка на `_ws_open` + `recover()`;
`recover()` зовётся и на AppState active (CallContext). **Висяк прозвона**
(17.09): в `_onCallActive` наш инициаторский peer без remoteDescription
через 5с пересобирается по tie-break'у (`staleTimers`, чистятся в
`_clearTimers`); глейр решает tie-break (меньший id — инициатор), а НЕ
роль прозвона — иначе позвонивший с телефона отбрасывал оффер вошедшего
позже десктопа с меньшим id; ансвер/кандидат без peer'а — дроп;
`pending`/`pendingScreen` несут chat_id: `discardPending(chatId)` на
«Отклонить» (CallContext.reject) и на пустой call_active (60с-таймаут
приходит ТОЛЬКО так, без call_end), `_flushPending` берёт только сигналы
текущего чата и только с оффером (иначе после «Отклонить» отвечали
мёртвому офферу и блокировали tie-break, а чужой чат получал фантомный
входящий). **Приём
экрана с десктопа**: десктоп шарит ОТДЕЛЬНЫМ simple-peer'ом на каждого
(`purpose: "screen"`, сам инициатор, `role: "sender"`); мобилка держит
`screenPeers` (только приём), отвечает с `role: "receiver"` (десктоп так
маршрутизирует ответ в свой отправляющий peer), `screen_share_status
{sharing:false}` и call_end гасят плитку сразу; `pendingScreen` — экран,
начатый пока мы ещё «звонили». UI (CallContext): `screens` +
`ScreenTiles` сверху (objectFit contain, key по видеодорожке), тап —
`screenFocus`: экран на всё, участники в полосу 104px (НЕ размонтируем —
в вебе через их RTCView играет звук). **Видео-линия ЕСТЬ ВСЕГДА**:
`_createPeer` при выключенной камере сразу заводит
`addTransceiver("video", {direction:"sendrecv", streams:[localStream]})` и
кладёт его sender в `videoSenders` — как десктоп. `streams` ОБЯЗАТЕЛЕН:
он даёт m-line msid нашего потока; без него видеодорожка приезжала на
десктоп «сиротой» (`event.streams` пуст), а simple-peer на такие не
реагирует вовсе (ни 'stream', ни 'track') — включённая на телефоне
камера на компе была чёрным экраном. С msid дорожка входит в тот же
поток, что и звук, и десктоп получает её при первом согласовании;
msid, появившийся позже (ренегосиацией), браузер в новый 'track' не
превращает — поэтому именно при создании транссивера. Без неё в согласованном SDP видео нет
вовсе, и включённая позже камера ЛЮБОЙ стороны требует ренегосиации,
которую отвечающая сторона начать не может (m-line добавляет только
офферящий) — отсюда «позвонил с компа без видео, телефон вошёл, включил
видео на компе — не видно». `enableCamera` после `replaceTrack`
дожимает `_renegotiate`, если `currentDirection` у слота всё ещё null.
**Экран С ТЕЛЕФОНА** (0.9.0):
кнопка «экран» в звонке (Android и PWA в десктопном браузере — где есть
getDisplayMedia; `canShareScreen`) → `webrtcService.startScreenShare`:
`mediaDevices.getDisplayMedia` (натив — `android.resolutionScale` 0.6:
полный 1080×2400×30fps на несколько кодировщиков mesh — перебор для
телефона) и ОТДЕЛЬНЫЙ RTCPeerConnection на каждого участника
(`screenSendPeers`, purpose=screen, role=sender, мы инициатор — зеркало
десктопа); ответы с role=receiver идут в `_applyScreenSendSignal`, а не в
приёмные screenPeers (один собеседник может одновременно показывать нам и
смотреть наш); опоздавшему участнику экранный peer открывается из
`_createPeer`; ICE рестартим сами (инициатор); `screen_share_status
{sharing}` шлём как десктоп; стоп из системной шторки / «Stop sharing» =
`ended` у дорожки → `onScreenShareEnded` гасит кнопку; teardown звонка
гасит шаринг первым (отпускает MediaProjection). НАТИВ (только новым APK):
Android 14+ пускает MediaProjection только процессу с РАБОТАЮЩИМ
foreground-сервисом типа mediaProjection, поднятым ПОСЛЕ согласия в
системном диалоге — rn-webrtc умеет это сам (свой `MediaProjectionService`
в манифесте библиотеки), но флаг по умолчанию выключен:
`plugins/withWebRTCMediaProjection.js` (а) вписывает
`WebRTCModuleOptions.getInstance().enableMediaProjectionService = true` в
MainApplication.onCreate, (б) кладёт `res/drawable/ic_notification.xml`
(bitmap-алиас на notification_icon от expo-notifications) — библиотека
ищет его по getIdentifier и НЕ поставляет, без него «Invalid notification
(no valid small icon)» = краш при первом же старте шаринга; разрешение
FOREGROUND_SERVICE_MEDIA_PROJECTION — в app.json. Сервис notifee остаётся
microphone|camera — тип mediaProjection ему не нужен.
ЗВУК в звонке (0.8, `services/callAudio.ts`): кнопка 🔊/🔈 — громкая связь
↔ разговорный динамик через **react-native-incall-manager** (нативный
модуль => только новым APK, не по OTA; в вебе metro-стаб + кнопка скрыта
по Platform). InCallManager.start ТОЛЬКО на активном звонке (на входящем
его IN_COMMUNICATION придушил бы наш рингтон), stop — в клинапе.
Персональная громкость участника — `track._setVolume(gain)` (0..10,
штатное API rn-webrtc, свой натив не нужен; в вебе метода нет — молча
пропускаем): тап по плитке раскрывает −/+ прямо в подписи, шкала
0/25/50/75/100/150/200/300%, не-100% видно в подписи и свёрнутой.
Применяется на КАЖДУЮ смену remotes (дорожка приезжает позже участника) и
сразу при клике, минуя ре-рендер. Оба параметра переживают перезапуск
(secureStorage, как мьют чатов); включение СВОЕЙ камеры уводит звук на
громкую связь, если человек не трогал кнопку в этом звонке.
«Выключить динамик» шлём НЕ как false: в библиотеке false → flag=-1 =
принудительный EARPIECE, и он выигрывает у Bluetooth/проводной гарнитуры
(наушники бы молчали). Не-boolean → flag=0 = маршрут по умолчанию —
хелпер `forceSpeaker`. Аудиосессия забирается при ПОДКЛЮЧЕНИИ участника,
а не по inCall: IN_COMMUNICATION глушил бы наш гудок/рингтон (expo-audio).
BLUETOOTH_CONNECT (Android 12+) в app.json + запрос в `ensurePermissions`
рядом с микрофоном ОБЯЗАТЕЛЕН: без него BT-менеджер библиотеки выходит на
старте и гарнитуры вообще нет в списке устройств. SCHEDULE_EXACT_ALARM/
USE_EXACT_ALARM — чтобы напоминания не уезжали в Doze (expo-notifications
сам падает на неточный setAndAllowWhileIdle, если разрешения нет).
В 0.8 заодно объявлены НА ВЫРОСТ (манифест правится только новым APK, а
код поверх них доедет по OTA): USE_FULL_SCREEN_INTENT — полноэкранный
входящий звонок поверх блокировки через notifee;
REQUEST_IGNORE_BATTERY_OPTIMIZATIONS — подсказка «отключи оптимизацию
батареи» для самсунгов, которые режут фоновые звонки и пуши.
Нативный батч 0.9.0 (SDK 57 + экран С телефона, runtimeVersion 9) —
сделан 18.09; всё объявленное для 0.8 в манифесте осталось.
**Фоновый сервис звонка** — ПОДТВЕРЖДЁННАЯ ПРИЧИНА «Гандола не отвечает»
в середине звонка. ANR-трейс с телефона хозяина: «A foreground service of
FOREGROUND_SERVICE_TYPE_SHORT_SERVICE did not stop within a timeout:
ComponentInfo{com.gandola.chat/app.notifee.core.ForegroundService}», при
этом main-поток стоял в обычном Looper'е — приложение НЕ висло вообще.
notifee объявляет свой сервис в манифесте как `shortService`, а у того
жёсткий лимит в несколько минут: разговор дольше — система бьёт ANR.
Лечится ДВУМЯ частями, обе обязательны:
(1) **манифест** — плагин `plugins/withCallForegroundServiceType.js`
переопределяет тип сервиса на `microphone|camera` (`tools:replace`, иначе
мержер падает на конфликте с библиотечным shortService). Это НЕ правится
по OTA — только новым APK;
(2) **рантайм** — `foregroundServiceTypes` в displayNotification:
MICROPHONE всегда, CAMERA только когда камера реально включена (тип
требует ВЫДАННОГО разрешения, в голосовом звонке его может не быть, а
notifee честно передаёт наши типы в трёхаргументный startForeground —
проверено по классам AAR). Манифест при этом объявляет надмножество.
Без типа camera система ещё и ОТБИРАЕТ камеру у свёрнутого приложения:
дорожка остаётся, кадров нет, у собеседника вечный стоп-кадр даже после
возврата (лечили ручным «выкл/вкл»).
Уведомление переобъявляется на каждый тумблер камеры ОТДЕЛЬНЫМ эффектом
(не stop/start сервиса). `registerCallForegroundRunner()` зовётся НА
УРОВНЕ МОДУЛЯ в App.tsx: система может поднять сервис раньше любого
компонента, и без обработчика он не успевает стартовать за 5с = ANR.
Страховка сверху: на возврате из фона `webrtcService.isCameraDead()`
(readyState==="ended" или muted) → `restartCamera()` через 600мс;
`enableCamera` мёртвую дорожку выбрасывает, а не ставит ей enabled=true.
«Заметки»: кнопка 📝 в списке чатов → notesApi.open → ChatScreen с
isNotes (⏰-шторка: пресеты + сегодня/завтра + ЧЧ:ММ, БЕЗ нативных
пикеров; карточка /reminder с отменой; локальные уведомления через
services/reminders.ts + ресинк после логина). Камера в звонке:
switchCamera (натив track._switchCamera, веб — реаквизиция по facingMode
+ replaceTrack), кнопка 🔄 видна при включённой камере, mirror только у
фронталки. Имя ЛС-чата без собеседника (Заметки) — ветка is_notes в
useChats/getChatName, иначе показывался бы сам юзер.
Сообщения: двойной тап = ❤️-реакция (тоггл; одиночный тап пустой —
задержек нет, тап по фото ловит внутренний Pressable), меню сообщения
(реакции/ответить/переслать/закрепить) — НИЖНИЙ ШИТ Modal-ом поверх
экрана с превью сообщения (инлайн-вариант у нижних сообщений уезжал за
край экрана).
Кружки — `app/circles.py` в разделе сервера (компоненты CircleMessage/
CircleRecorder/CircleCamera). Голосовые (ChatScreen + VoiceMessage): перед записью выгружаются ВСЕ
живые плееры голосовых (unloadAllVoicePlayers — живой Sound держит
аудио-сессию на части андроидов), ретрай prepare — только со СВЕЖИМ
объектом Recording (упавший prepare портит объект навсегда — ловили
«одно голосовое за запуск»), busy-флаг со сторожком 6с. Кнопка 📝
Заметок показывает ошибку вместо молчания (404 = «сервер не обновлён»).
**Видео**: `components/VideoMessage.tsx` — плашка ▶ с именем файла, по тапу
ролик открывается ВО ВЕСЬ ЭКРАН (`MediaViewer` с `video: true`, expo-video
`VideoView` + `nativeControls` + `fullscreenOptions {enable:true}`;
кнопка «Сохранить» — В ФУТЕРЕ под контентом, а не оверлеем: абсолютная
накрывала дорожку перемотки нативных контролов).
Инлайн-плеер в ленте не держим (был в 0.9.0 и не работал): строка
сообщения обёрнута в Pressable (двойной тап ❤️, долгий — меню) и
Swipeable, они перехватывают касания у нативных контролов — ролик
запускался, но его нельзя было ни остановить, ни перемотать, ни
развернуть; плюс десяток смонтированных плееров = десяток декодеров.
Сохранение в галерею — `MediaLibrary.Asset.create` (класс-API SDK 57;
старый `saveToLibraryAsync` теперь только ругается deprecation-ошибкой и
ничего не делает). «Фото/видео» в скрепке = ImagePicker с
`mediaTypes: ["images","videos"]`, ролики >50 МБ отсеиваются до отправки
по `fileSize`; превью последнего сообщения в списке чатов 🎤/🖼/🎬 —
`filePreview` в useChats (как markers.ts на десктопе).
**Тап по пушу**: `navigationRef` копит переход в `pendingLink`, если
навигатор ещё не готов (холодный старт из пуша приходит раньше, чем
смонтирован контейнер — он ждёт чтения токена), и `flushPendingLink()` в
`onReady` его выполняет; без этого пуш открывал приложение «просто так».
Параметры из пуша неполные (только id и имя чата), а `peer_user_id` у
серверов до 22.09 был СВОИМ id получателя (сервер брал «не отправителя»
относительно отправителя — см. раздел сервера): шапка была с пустым
кружком / своей аватаркой, тап по ней открывал свой профиль, звонок из
шапки шёл бы себе. ChatScreen лечит сам: если нет `avatarUrl`, собеседник
ЛС отсутствует или равен себе, у группы нет `allowAllWrite`/`createdBy` —
берёт карточку чата из `chatApi.list()` и дописывает параметры через
`navigation.setParams` (собеседник = участник ≠ я), дальше экран как
открытый из списка. Работает и со старым сервером.
Звонковый пуш вдобавок поднимает плашку «Входящий» через
`setCallInviteHandler` — пока телефон спал, его сокет был мёртв и оффер
звонящего (`send_to_user` без живых сокетов) пропал, по WS плашка уже не
придёт. «Принять» в такой плашке идёт не `joinCall` (отвечать нечему), а
`joinOngoing` → `call_join`; выбор — по `webrtcService.hasPendingOffer`.
**Экран «Обновления»** (вариант C из эскизов, выбор хозяина 22.09; вход —
строка «Обновления» в MyProfileScreen сразу под «Все настройки», а НЕ в
настройках — так попросил): `screens/profile/UpdatesScreen.tsx` (роут
`Updates` в ProfileStack), логика — `services/updates.ts`. В строке —
версия (`myVersion()` = `Constants.nativeAppVersion`, в PWA —
`expoConfig.version`) и лаймовый бейдж `useUpdateBadge()` = скачанный OTA
(`Updates.useUpdates().isUpdatePending`) + новая сборка APK из кэша
модуля (наполняют `checkForUpdates` по кнопке, `noteApkInfo` из окна
«обнови меня» и `loadLastCheck` — время и найденный APK переживают
перезапуск в secureStorage `gandola.updates.lastCheck`, найденная сборка
перепроверяется по build > своего). **Своя версия и сборка — из
`expo-application`** (`Application.nativeApplicationVersion/
nativeBuildVersion`, фолбэк на Constants; с 22.12): expo-constants в
SDK 57 на Android `nativeAppVersion`/`nativeBuildVersion` НЕ отдаёт
(их нет в ConstantsService.kt, в типах deprecated) — с 0.9.0 по 22.12
телефон «не знал» свою сборку: крупная версия на экране была версией
OTA-кода (`expoConfig.version`), строки «сборка N» не было, а «обнови
меня» и плашка «есть новая сборка» молчали у всех (заметил хозяин
22.12: после OTA показалось «0.9.3», хотя стоял APK 11 без новой
иконки). expo-application в APK есть через expo-notifications
(автолинк), поэтому фикс уехал по OTA; в package.json не добавлен
нарочно — его правка = ещё один APK. Экран: крупная версия, «сборка N ·
runtime R · канал C», две карточки-пояснения (Код по воздуху:
«встроенный в сборку» либо дата+7 символов updateId; Сборка APK),
«Проверить сейчас» → `checkForUpdateAsync` → `fetchUpdateAsync` →
плашка «есть обновление кода» с «перезапустить сейчас» (`reloadAsync`),
затем `GET /apk/info` → плашка «есть новая сборка» с «скачать APK»
(`/apk`); ошибка OTA-канала не роняет проверку сборки; «Всё свежее.
Последняя проверка …». В PWA — только версия с пометкой «обновляется
сама» и «Список изменений» (`ChangelogModal` — вынесен из
WhatsNewModal, тот его переиспользует). `components/SettingsRow.tsx` —
общая строка навигации (label/value/badge/›). Проверено Playwright
(`scratchpad/pw/shot_updates.js`).
Версия своя (0.9.x, app.json+package.json).
**OTA не качается у одного человека** (хозяин 23.12, скрин: 0.9.3,
«Код по воздуху: встроенный в сборку», «Проверить сейчас» →
«ExpoUpdates.fetchUpdateAsync has been rejected → Failed to download new
update»): манифест с u.expo.dev приходит (checkForUpdateAsync нашёл
обновление), а файлы бандла с CDN Expo не скачиваются — у человека на
встроенном в APK JS (changelog 2026-12-18, без кружков), и каждый запуск
молча падает так же. Сам expo-updates в ошибку кладёт только общую фразу;
причина — в его нативном логе: `updates.ts readUpdatesErrors()` читает
`Updates.readLogEntriesAsync` (час, уровни error/fatal, до 3 строк
`код: сообщение`) и дописывает к тексту ошибки на экране «Обновления» +
`logEvent` в буфер «Нашёл баг» (и один раз при старте из `loadLastCheck`
— ошибки запуска). Тот случай решился сам: после перезапуска приложения
обновление скачалось — разовый сбой сети, не блокировка. Если повторится
стабильно: UnknownHost/timeout в репорте = провайдер/DNS/VPN режет CDN
Expo (как GitHub-CDN, грабля №12), лечится на стороне человека; если
таких людей станет несколько — свой сервер обновлений по протоколу
expo-updates на VPS (`updates.url` в app.json = новый APK, и `eas update`
заменяется своей выгрузкой бандла).

## Локальная проверка (как я гоняю без окружения хозяина)

- Сервер: venv + `pip install -r requirements.txt`; компиляция
  `python -m compileall app/`; **живой постгрес**: в контейнере есть
  `/usr/lib/postgresql/16/bin` — initdb/pg_ctl от `nobody` в /tmp, порт 5433,
  `DATABASE_URL=postgresql+asyncpg://gandola:gandola@localhost:5433/…
  python -m alembic upgrade head`. Интеграционные тесты: monkeypatch
  `app.opendota.*` фейками и дёргать поллер напрямую; HTTP — fastapi
  TestClient + `create_access_token(id)` (login не нужен). Контейнер
  сессии пересоздают — venv/кластер/scratchpad пропадают (30.09 всё
  ставил заново): `su nobody -s /bin/sh -c "initdb -D /tmp/gandola-pgtest/
  data --auth=trust -U gandola"` → `pg_ctl start -o "-p 5433 -k
  /tmp/gandola-pgtest"` (без `-k` сокет лезет в /var/run/postgresql и
  падает по правам) → `createdb -h localhost -p 5433 -U gandola gandola`;
  env для тестов
  `SECRET_KEY=test-secret UPLOAD_DIR=/tmp/gandola-uploads-test`; тесты
  запускать ИЗ `server/` (alembic.ini); в TestClient-тестах БД дёргать
  через `c.portal.call(coro)`, а после любого `asyncio.run` перед
  TestClient — `await engine.dispose()` (иначе asyncpg «another operation
  is in progress»). Тесты октября: scratchpad `test_october.py` (движок:
  кривая, ротации 5/7, новые предикаты, штрафы) и `test_october_api.py`
  (/me с темой и уровнями, косметика 13–30, recalc с срезом до 12).
  Смоук «как в октябре» глазами: `run_october_server.py` (uvicorn на
  8000 с подменой `app.api.compendium.current_season` → "2026-10"),
  `seed_october.py` после `seed_pwa.py` (привязки, профили сезона,
  косметика 13–30 у gandola), `pw/shot_october.js` — шапка с паутиной на
  PWA 400×800 и десктопе, вкладка КОСМЕТИКА с замками, переписка со
  свечением/обводкой/значком (кнопка входа PWA ищется по /ВОЙТИ/ —
  neo-скобки; из Гандолиума на десктопе выходить Escape'ом — «✕» в
  тайтлбаре закрывает окно приложения); `pw/shot_bingo.js` — вкладка
  БИНГО на обоих (seed_october даёт gandola три открытые пасхалки; на
  PWA тап по открытой клетке — по `accessibilityLabel` «Открыто: …»).
- Клиент: `npm install && npx vite build`. Движок компендиума тестируется
  без БД (SimpleNamespace-строки + UserCtx).
  **Тестовая Windows-сборка ДО мержа — лучший способ (16.12, сработало)**:
  хозяин ставит тег на ветку PR — `git fetch origin <ветка> && git tag
  v3.1.1-test origin/<ветка> && git push origin v3.1.1-test` → Release
  срабатывает на любой `v*` и собирает ЧЕРНОВИК `v<версия из package.json>`
  с нормальным Setup.exe; хозяин скачивает из черновика, Publish НЕ жмёт.
  Настоящий тег после мержа находит тот же черновик и заменяет файлы
  (грабля №15), тестовый тег потом удалить (`git push origin
  :refs/tags/v3.1.1-test`). Пуш exe веткой в репо НЕ работает: GitHub
  отбивает файлы >50 МБ предупреждением и >100 МБ ошибкой, а `git add -A`
  на orphan-ветке без .gitignore утащил node_modules (чекаут обратно
  снёс их из рабочей копии — `npm ci` заново).
  **Тестовая Windows-сборка ИЗ КОНТЕЙНЕРА** (запасной путь; Actions из
  сессии запускать нельзя — 403, релизы создавать тоже): `npm run
  build && npx electron-builder --win portable --publish never
  --config.win.signAndEditExecutable=false --config.portable.artifactName=
  'GandolaChat-Portable-${version}.exe'` → `release/*.exe` (~80 МБ),
  отдать через SendUserFile. NSIS-установщик тут НЕ собрать: electron-builder
  делает деинсталлятор, запуская установщик под wine, а wine (и wine32 после
  `dpkg --add-architecture i386`) в песочнице падает на старте
  («free(): invalid pointer»/segfault); `signAndEditExecutable=false`
  пропускает rcedit (тоже wine) — у exe стандартная иконка и версия в
  свойствах файла, на работу не влияет. Без VITE_* в окружении бандл
  смотрит на прод (https-фолбэк) — для тестовой сборки так и надо.
- Мобилка: `npm install` (postinstall патчит типы rn-webrtc) → `npx tsc
  --noEmit` (шум: TS1323 и две старые ошибки MessageSearchScreen — не
  чинить); веб-бандл `EXPO_OFFLINE=1 CI=1 npx expo export -p web
  --output-dir dist --clear && node scripts/postbuild-web.js` (`--clear`
  — иначе кэш Metro в /tmp отдаёт манифест со старой версией); смоук PWA — сид
  `scratchpad/seed_pwa.py`, uvicorn на 8000, симлинк `server/web →
  mobile/dist` (в .gitignore; сервер монтирует `/app` при старте —
  симлинк создавать ДО запуска uvicorn, иначе PWA 404), Playwright
  (`NODE_PATH=$(npm root -g)`); белый экран = смотреть `pageerror` в
  консоли (модуль без веб-реализации → стаб в metro.config). Натив без
  Android SDK: `npx expo prebuild --platform android --no-install
  --template <tgz>` (шаблон — `npm pack expo-template-bare-minimum@sdk-57`;
  gitignored `google-services.json` подложить пустышкой) → проверить
  манифест / MainApplication.kt / res, потом `rm -rf android
  google-services.json`. Плагины с чистой функцией (`applyServiceType`,
  `enableMediaProjectionService`) гоняются node-скриптом без prebuild.
- **Сквозные звонки в браузере** (22.09; звонки PWA ↔ десктоп с камерой
  проверяются БЕЗ телефона): десктопный рендерер собирается под локальный
  сервер (`cd client && VITE_API_URL=http://127.0.0.1:8000
  VITE_WS_URL=ws://127.0.0.1:8000 npx vite build`) и раздаётся статикой
  (`python3 -m http.server 5174` из `client/dist/renderer`; в браузере всё
  живёт через `window.electron?.`-гарды), PWA — на :8000 через симлинк;
  Chromium с `--use-fake-device-for-media-stream
  --use-fake-ui-for-media-stream` даёт фейковую камеру (зелёный «пакман» —
  кадр нечёрный, проверяется через canvas). `scratchpad/pw/call_e2e.js`:
  телефон (gandola) звонит, десктоп (Костян) принимает (сперва закрыть
  «Понятно» у «Что нового» — оно накрывает баннер звонка), телефон
  включает камеру → на десктопе `[data-tile-id="remote-<id>"] video` с
  videoWidth>0, плюс msid в первом оффере (`setLocalDescription`
  перехвачен через addInitScript); `call_e2e_reverse.js`: десктоп звонит
  с выключенной камерой, телефон принимает, десктоп включает камеру →
  `<video>` на телефоне живой (сценарий находки №1 партии 0.9.1).
  Селекторы: на мобилке — `accessibilityLabel` кнопок звонка (Позвонить/
  Принять/Отклонить/Микрофон/Камера/Показ экрана/Завершить → aria-label в
  PWA), на десктопе — `title` кнопок («Звонок», «Включить камеру»,
  «Завершить звонок»). `shot_video_viewer.js` — просмотр видео на 400×800:
  кнопка СОХРАНИТЬ ниже `<video>`; сам ролик в headless Chromium серый —
  там нет H.264, это не баг. Тестовое видео в чат — POST
  `/api/chats/{id}/files` с `server/assets/compendium/intro.mp4`.
  `shot_poker_leave.js` / `desk_poker_leave.js` — «встать» посреди турнира
  на PWA и десктопе (стол на троих через API, раздача идёт): место
  вставшего пропадает, кнопки нет, в API is_active=false.
  `pw/call_relogin.js` — звонок после «Выйти → Войти» (десктоп ↔ десктоп
  в двух контекстах, рендерер на :5174 против сервера на :8000; успех =
  `[WebRTC] webcam CONNECTED to peer` у обоих). Сборку рендерера под
  локальный сервер гонять в FOREGROUND и через `./node_modules/.bin/vite`:
  фоновый bash теряет `cd`, и `npx vite` из чужого каталога скачивает
  vite 8, который падает на «Cannot resolve entry module index.html».

## Грабли (уже кусали — не наступать)

1. **Identity map**: expire_on_commit=False + повторный select после ручного
   INSERT = стейл-объект. Перечитка — только с
   `.execution_options(populate_existing=True)` (покерные места).
2. **rollback экспайрит всё**: обращение к атрибуту после rollback в async =
   MissingGreenlet (даже в логе внутри except). В джобах — снапшоты
   примитивов + свежий select на итерацию.
3. **IPv6 на VPS сломан**: Cloudflare-хосты (OpenDota) виснут до таймаута.
   httpx-транспорт прибит к IPv4 — не убирать.
4. **Релизы**: черновик + последовательные джобы (Linux → Windows). Публикует
   хозяин руками. Параллельность возвращать нельзя (гонка v2.1.8).
5. **Сообщения ВЕЧНЫЕ**: авто-TTL давно снят, чистка только админ-кнопкой.
   Не вешать expires_at на новые типы сообщений (карточкам уже снимали).
6. **Спуф серверных маркеров** (`/quest_card`, `/poll N`): щиты в трёх
   местах (новое сообщение, edit, caption файла) режут ОБА маркера — при
   новых путях создания сообщений добавлять; новые серверные маркеры
   включать в те же щиты (рукописный /poll с живым опросом чата рисовал
   бы вторую рабочую карточку от чужого имени).
7. **SECRET_KEY** стабильный; `VITE_API_URL` пустой в секретах = клиент со
   сломанным адресом (https-фолбэк в api.ts/ws.ts — страховка, не убирать).
8. **chat_updated** идёт без last_message — клиенты мержат с сохранением
   превью; не «упрощать».
9. Проверяй ВЕТКУ и СОСТОЯНИЕ ПРОДА, не только репо: nginx/certbot/coturn
   живут на VPS; «этого нет в репо» ≠ «этого нет».
10. **Мобильный /me при старте**: сетевые/5xx ошибки НЕ разлогинивают —
    токен выкидывается только на 401/403 (AuthContext). Иначе PWA с ярлыка
    разлогинивала людей при секундном отсутствии сети («не могу зайти»).
11. **OTA ходит по runtimeVersion, и он теперь РУЧНОЙ** (`"runtimeVersion":
    "9"` в app.json = сборка 0.9.0 на SDK 57; было `policy: appVersion` —
    из-за него ЛЮБОЙ бамп
    version заставлял всех 50 человек качать APK заново, даже ради
    JS-правки). Правило: `version`/`versionCode` поднимаем свободно, JS
    едет по воздуху ко всем с тем же runtimeVersion; **runtimeVersion
    поднимаем ВРУЧНУЮ И ОБЯЗАТЕЛЬНО при любом нативном изменении** —
    новый нативный модуль, разрешение в манифесте, апгрейд Expo SDK,
    смена config-плагина. Забыть = отправить в старые сборки JS, который
    зовёт отсутствующий натив (краш у всех). Держим runtimeVersion равным
    versionCode той сборки, где натив менялся последний раз. Новый APK
    собирается Actions'ом на изменение app.json/package.json/eas.json.
12. **GitHub-CDN душится у RU-провайдеров**: прямое скачивание release-
    ассетов виснет на ~100% («загрузка не завершена»). Большие файлы для
    людей раздаём со СВОЕГО VPS (`/apk`, app/apk_mirror.py), GitHub — только
    как источник для зеркала и фолбэк.
13. **Плавающие теги базовых образов** (`python:3.12-slim`, `postgres:16`)
    переезжают на новый Debian и ломают сборку ДВАЖДЫ по-разному: сперва
    неразрешимый apt (exit 100), потом — тихо: бинарник с trixie (glibc
    2.41) собрался, скопировался и падал в рантайме на bookworm (2.36).
    Все стадии multi-stage — на ОДНОМ прибитом дистрибутиве, менять
    парой. И любой скопированный бинарник проверять в самой сборке
    (`RUN pg_dump --version`) — иначе о поломке узнаёшь, когда бэкап
    понадобился.
14. **PR смержили, пока я ещё пушил**: хозяин мержит быстро (#79 — через
    полчаса после создания, ночью, и сразу тег + релиз). После мержа
    GitHub удаляет ветку, а обычный push молча ВОССОЗДАЁТ её со старой
    историей — три пакета и возврат ⛽ полдня лежали в ЗАКРЫТОМ PR, я
    даже правил его описание. Перед КАЖДЫМ push'ем/правкой описания —
    `merged` у PR (pull_request_read) + `git fetch origin main`; смержен
    → rebase хвоста на origin/main, push --force-with-lease, НОВЫЙ PR.
    Десктоп-фикс поверх уже выпущенного тега = НОВАЯ версия (2.3.12), а
    не правка «той же» 2.3.11 — автообновление и «Что нового» ходят по
    версии.
15. **Релиз «сделал 2 файла и встал»** (v2.3.12, 17.09): сборка занимает
    секунды, а ВЫГРУЗКА ассетов в GitHub в плохой вечер идёт по 6–9 минут
    на файл (deb 6 мин, exe 9 мин) — шаг `npm run dist` висит 10+ минут
    вместо двух, Windows-задача (`needs: build-linux`) не стартует, и
    черновик стоит с 2–3 файлами. Это не поломка: смотреть Actions, а не
    релиз. Первый прогон висел 13 минут — «Cancel workflow» → «Re-run all
    jobs» отработал: electron-builder нашёл черновик по тегу и доложил/
    заменил файлы (черновик и тег НЕ удалять). Комплект — 6 файлов:
    AppImage, deb, latest-linux.yml, Setup.exe, .blockmap, latest.yml.
    Отменить/перезапустить прогон из сессии нельзя (403 на Actions у
    интеграции) — только хозяин руками. Логи задачи API отдаёт ТОЛЬКО
    после её завершения. Попутно: actions/checkout@v4 и setup-node@v4
    ругаются на Node 20 (принудительно Node 24) — в mobile-release.yml
    подняты до v5 (Node 22), release.yml и mobile-ota.yml — при случае.
16. **Мажорный апгрейд Expo молча меняет РАНТАЙМ, а не только API.** SDK 57
    (0.9.0 → правки в 0.9.1): подменённый глобальный `fetch` уронил все
    загрузки файлов; expo-media-library на вебе требует натив ПРИ ИМПОРТЕ
    (белый экран PWA), а на нативе `saveToLibraryAsync` стал заглушкой с
    руганью; RTCView (SurfaceView) на новой архитектуре стал рисоваться
    ПОВЕРХ оверлеев; нативные контролы expo-video не выживают под
    родительским Pressable, а фулскрин у них по умолчанию ВЫКЛЮЧЕН
    (`fullscreenOptions`). Ничего из этого не ловится ни `tsc`, ни
    веб-сборкой, ни prebuild'ом — только руками на телефоне. Поэтому
    нативный батч идёт тестовой сборкой (publish=false) и правится по
    списку находок, а не мержится «раз собралось».
17. **KeyboardAvoidingView на Android в edge-to-edge — пустышка.** RN
    0.86 считает keyboardDidShow по `getWindowVisibleDisplayFrame`, а с
    setDecorFitsSystemWindows(false) рамка не меняется: `screenY` = низ
    экрана, перекрытие «ноль», отступа нет — поле ввода накрыто целиком,
    и никакой `behavior`/`keyboardVerticalOffset` не поможет (0.9.2
    ушла хозяину с этим). Клавиатуру объезжаем корнем приложения по
    инсету ime() (`components/KeyboardInset.tsx`, reanimated); чинить
    KAV в экранах — не надо.
18. **`pkill -f "uvicorn app.main:app"` убивает СВОЮ же оболочку**, если в
    той же команде есть строка запуска uvicorn (шаблон совпадает с
    командной строкой bash → exit 144, дальше ничего не выполняется).
    Глушить через `for p in $(pgrep -f "python -m uvicorn app.main:app");
    do [ "$p" != "$$" ] && kill "$p"; done`. Там же: симлинк `server/web`
    создавать ДО старта uvicorn — `/app` монтируется на старте, иначе PWA
    404 и кажется, что сборка битая.
19. **Уровень — величина СЕЗОННАЯ, не глобальная.** Все места, где
    считается уровень (`level_for_gas`), обязаны передавать season:
    сентябрь-2026 живёт по старой линейке без потолка, октябрь+ по кривой
    с потолком 30. Без season функция считает по новой кривой — для
    снапшота старого сезона это «понижение» людей задним числом. **Зачёт
    в comp_max_level — ТОЛЬКО через `engine.level_for_cosmetics`** (старые
    сезоны ≤12): поллер (`_apply_and_announce`, `_handle_team`) и
    `bets.recalc_max_level` зовут его — ревью 01.10 поймало, как поллер
    поздним парсом сентябрьской катки задирал «сороковой» поверх среза
    миграции 0016, а следующая ставка всё снимала. При
    новой косметике — порог в `UNLOCKS` + слетание в
    `bets.recalc_max_level` (рамки — через `LEVEL_FRAMES`) + валидация в
    PATCH /cosmetics, все три; в клиентах — merge `profile_updated`
    (Main.tsx: comp_extra) — иначе чужие обновки видны после перезапуска.
20. **`wsService.disconnect()` на «Выйти» стирает ВСЕ WS-хендлеры** (десктоп
    ws.ts `handlers.clear()`), а Main при следующем входе перемонтируется
    и вешает только СВОИ. Любой сервис-синглтон с `wsService.on(...)` обязан
    перевешивать подписки при каждом init() (off перед on), а не под
    гардом «уже инициализирован»: presence.ts — так с 2.3.9, webrtc.ts —
    только с 2.3.18 (02.10 хозяин сменил аккаунт без перезапуска и звонки
    умерли в обе стороны). Симптом в баг-репорте: ws.ts видит `ws ←
    call_signal`, а `[WebRTC] signal IN` нет. Новый сервис с WS-подпиской
    — сразу по этому образцу. Буфер «Нашёл баг» живёт на весь запуск, а не
    на аккаунт: в репорте могут быть строки предыдущего логина (видно по
    `message_read user=<другой id>` на свой mark_read); время в строках —
    UTC, как в docker logs.

## Бэклог (одобрено хозяином, порядок — мой)

Пакет от 15.09 (ответы хозяина зафиксированы). СДЕЛАНО в PR #78 (2.3.10,
ждёт мержа): покер (настройки/%-кнопки/«сыграть ещё»/«за газ»/история) и
приз чемпиону сезона (пул, розыгрыш админом, подсказки, раскрытие в
финале); адверсариал-ревью обоих пакетов применено (9 находок). После
мержа хозяину: сервер по правилам (миграции 0013/0014/0015
сами), `git tag v2.3.10`, PWA-раскатка; **до 1 октября** админу завести
пул призов и нажать «Разыграть» в Гандолиуме — иначе финал сентября
пройдёт без приза (розыгрыш на сезон один, задним числом не делается).
Единый стиль десктопа — хозяин выбрал **вариант Б** (иконки + единый
набор эмодзи, без смены типографики), сделан в 2.3.11 (см. раздел
клиента). Вариант «В» (текст сообщений в Neo — Inter, моно только в
хроме) НЕ делаем без отдельной просьбы: моно-переписка кому-то нравится.
Хвосты звонков (ICE-restart/очередь сигналов на мобилке, приём экрана с
компа, экран опоздавшему) — сделаны 16.09 (OTA, натив не менялся).
Экран С телефона — сделан в нативном батче 0.9.0 (см. раздел мобилки).
Покерная шпаргалка + «Шансы» на мобилке — сделаны 16.09:
`screens/chats/PokerAssist.tsx` под столом, математика —
`services/pokerAssist.ts` = КОПИЯ десктопного `pokerAssist.ts` (общего
пакета нет — править оба), тумблер «Шансы» в secureStorage. Стол на
телефоне (`PokerTable`, 0.9.2): места — коробки SEAT_W×SEAT_H на овале,
радиус считается от РЕАЛЬНОГО размера стола (onLayout), чтобы коробка
целиком была внутри (раньше своё место с картами свисало за нижний край,
боковые заезжали за рамку); содержимое прижато к дальнему от центра
краю; сам стол капается и по ВЫСОТЕ видимой области (`maxHeight` из
onLayout ScrollView) — иначе своё место уезжало под панель действий и
между картами и кнопками приходилось скроллить. Проверка — Playwright на
400×800 (`scratchpad/pw/shot_poker_phone.js`: стол через API, замер
bounding-box'ов мест относительно стола).
Два столбца PWA на широких экранах — сделаны 17.09 (см. раздел мобилки).
PR #79 хозяин смержил и выпустил как 2.3.11 вечером 16.09 — только со
стилем «Б» (грабля №14); хвост (три мобильных пакета, возврат ⛽, видео
в чате, три бага звонков, «обнови меня», лог диска) — PR #80, смержен
и выпущен 2.3.12 вечером 17.09 (релиз собирался с перезапуском —
грабля №15). Ветка после этого перезапущена от main. Батч 18.09 (PR #81,
2.3.14 + сервер): покер — часть чата (вариант 1) + стол с колонкой
переписки (вариант 2) + значок стола в сайдбаре + пуши на файлы +
офсайт вложений. **Нативный батч 0.9.0** (одобрен хозяином 18.09,
ОТДЕЛЬНЫЙ PR после #81): Expo SDK 51→57 + экран С телефона — новый APK,
runtimeVersion 9; мержить в main только после того, как хозяин поставил
тестовую сборку (Mobile Release → Run workflow → publish=false; merge в
main = публикация в mobile-latest, куда смотрит «обнови меня» у всех).
Это PR #82: три партии находок хозяина по тестовой сборке (0.9.1, 0.9.2,
третья — клавиатура/аватарка из пуша/«встать») закрыты, 22.09 вечером
хозяин проверил последнюю OTA — «вроде всё норм» — и в ночь на 23.09
смержил (#82, 8 коммитов). Деплой по таблице: сервер (обязательно — там
созвон, peer_user_id, «встать»), тег v2.3.15, APK 0.9.2 (сборка 11)
публикуется сам, PWA — команда из таблицы деплоя. Ветка после мержа
перезапущена от main (грабля №14), хвост — lock/.gitignore/CLAUDE.md.
**Октябрьский сезон Гандолиума** (одобрен хозяином 30.09: «всё остальное
делай, если будут вопросы пиши») — **PR #83** (открыт в ночь на 01.10):
2.3.16 + сервер (миграция 0016) +
мобилка по OTA: шкала уровней до 30 (сентябрь не пересчитывается),
хеллоуин (паутина/паук/🎃, шкурки названий, нежить/ночь), 108 заданий
(5 ежедневок / 7 недельных активных, именные от хозяина, два штрафных
анти), косметика 13–30 фаза 1, заставка снова у всех при новом ролике.
Новое интро-видео хозяин прислал 01.10 (Grok, 720p, 10 с, H.264+AAC, 13
МБ, moov в начале) — лежит в `server/assets/compendium/intro.mp4`, уедет
с деплоем сервера; проверка сквозная — scratchpad `pw/intro_reset.js`
(десктоп против локального сервера; ролик подменяется WebM с канваса,
потому что в headless Chromium нет H.264 и `onError` гасит оверлей —
без подмены кажется, что заставки нет; три сценария: флаг под старый
отпечаток, старый флаг «1», без флага со сменой `?v=` на лету — видео
обязано играть, а не висеть в паузе).
**Батч 02.10** (после мержа #83 и релиза 2.3.16; ветка перезапущена от
main — грабля №14): 2.3.17 + сервер + мобилка по OTA (CHANGELOG_ID
2026-10-02): ставки до 500 + ва-банк с объявлением, рубашки карт в покере
(косметика ур.16), громкость заставки (50% по умолчанию), «Нашёл баг» —
логи файлом в ЛС админу. Проверка: scratchpad `test_batch2_api.py` (30
проверок), `pw/shot_batch2.js` (стол с чужой рубашкой, косметика, ставки
с ВА-БАНК, заставка с ползунком, профиль с баг-репортом на десктопе и
PWA). Запуск прямо в Гандолиум: сперва объяснил (режим из localStorage),
хозяин попросил «при перезапуске всегда чат, страница „Выбери чат“» —
сделано в том же PR (Main.tsx режим больше не запоминается). **PR #84
смержен и выпущен как v2.3.17** (хозяин — пока я ещё отвечал; грабля
№14, ветка перезапущена от main). Хвост — PR #85 (смержен 02.10):
`BUG_REPORT_TO` — репорты только хозяину (админ с ником «Papa Gandola»,
зашит дефолтом в compose по просьбе «напиши сам», см. api/bugreport.py;
`.env` не трогать). **«Яшка в Тельняшке» переделана** (просьба хозяина
03.10, отдельный PR #87 с ветки `claude/hopeful-mccarthy-CNAWA-yashka`
от main, смержен и раскатан 03.10): сезонное разовое «победа на Снайпере
на саппорте (5+ вардов) с положительным KDA», 100 ⛽, см. quests.py;
проверка — scratchpad `test_october.py`. **Первые два баг-репорта через новую кнопку**
(02.10): тестовый — логи корректны; «Звонок не доходит до друга» — две
причины, обе в **PR #86** (хозяин смержил #85, пока я гонял тесты —
грабля №14, ветка перебазирована): десктоп 2.3.18 (webrtc.init
перевешивает подписки после «Выйти → Войти» + один сокет при быстром
повторном входе, грабля №20) и сервер (`_missed_call_timeout` по
identity). Хозяин уточнил: «проблема в основном с ОДНИМ пользователем»
— перелогин объясняет только его сессию 02.10, а не повторяемость с
одним человеком. Рабочие гипотезы: (а) зомби-сокет у того друга (ноут
спит / Wi-Fi / VPN; сервер уже выкинул, клиент не заметил) → сторож pong
на десктопе; (б) TURN ему недоступен (UDP режут) → coturn по TCP + типы
кандидатов и выбранный путь в логах; (в) он на старой версии/другом
клиенте. План: после следующего несостоявшегося звонка — репорты «Нашёл
баг» с ОБЕИХ сторон (без перелогина) + на VPS `docker compose logs
server | grep call_signal` (смотреть `sockets=` у target). Вторая
подсказка хозяина: у ТОГО ЖЕ друга «иногда не пускает с правильным
паролем» — на форме входа (`pages/Auth.tsx`) всё без `detail` от сервера
показывалось как «Ошибка. Попробуй снова», т.е. это сетевые ошибки
(нет ответа: DNS sslip.io / провайдер / VPN / антивирус) или 5xx от
nginx; сервер попыток входа не лимитирует (auth.py). → `describeAuthError`:
«Нет связи с сервером (ERR_NETWORK)…» / 401 / 403 / 429 / 5xx отдельно
(2.3.18); в буфер репорта axios-перехватчик пишет `api POST
/api/auth/login → ERR_NETWORK|401` — репорт после удачного входа покажет,
сеть это или пароль (буфер живёт весь запуск, приложение не перезапускать).
Туда же (03.10) — **сквозное гашение уведомлений** («прочитал на компе,
а на телефоне висит»): см. app/push.py `send_read_sync`, mobile
`notifications.ts`, десктоп `services/notify.ts`, sw.js. Деплой после
мержа #86: сервер по таблице + тег v2.3.18 + **PWA по команде из таблицы
(sw.js изменился!)**; натив — OTA сам (CHANGELOG_ID 2026-10-03).
Фаза 2 косметики — остаток в описании api/compendium.py, ждёт «давай».
**«Бинго» тайных** (просьба хозяина 01.10, в том же PR #83): вкладка
БИНГО на десктопе и мобилке, `/me.bingo` — см. api/compendium.py.
Допущения, о которых сказано хозяину: открытые — за всё время (коллекция),
закрытые без подсказок, порядок клеток общий (по номеру), бонуса за
«линию» нет (предложено как идея), чужие полки (/user/{id}) не менялись
— там тайные видны как раньше (название + «???»; карточка в чат и так
публичная).
**Иконка на хеллоуин** (просьба хозяина 01.10): выбран вариант Б (ночь,
тыква с G) с G потемнее (#84cc16 вместо неонового лайма — «не такой
неоновый»). Источник — scratchpad `icon-final.html` (SVG кодом, три
оттенка, паутина = геометрия HalloweenDecor) → `pw/render_final.js [оттенок]`
(Playwright: лист оттенков + PNG 16…1024; body ставится прозрачным —
`omitBackground` не убирает CSS-фон, углы уезжали серыми) → `make_ico.js`
(ICO из PNG-записей, как был исходный icon.ico; ImageMagick в контейнере
нет). Положено: десктоп `client/assets/icon.png` (256) + `icon.ico`
(16…256; electron-builder win/linux, main.ts окно и трей — уедет с релизом
2.3.16), PWA `mobile/public/icon-192/512.png` + `apple-touch-icon.png`
(180, БЕЗ скругления — iOS маскирует сам) + новый `public/favicon.ico`
(перекрывает сгенерированный из app.json `web.favicon`; app.json НЕ
трогаем — его правка = сборка APK) — уезжает с веб-деплоем. Натив
`mobile/assets/icon.png` + `adaptive-icon.png` на хеллоуин НЕ менял
(только новым APK; на рождество 22.12 хозяин решил менять — см. ниже). Обычная иконка на ноябрь
— вернуть файлы из git (`git checkout v2.3.15 -- client/assets
mobile/public`, favicon.ico удалить).
**«Недрочабрь» — сезон ноября-2026** (хозяин 31.10: «новые задания
вместо хеллоуинских, названия пошлее, связанные с девочками», из трёх
стилей выбрал «В»; список всех 108 названий прислан файлом и одобрен).
Ветка `claude/hopeful-mccarthy-CNAWA-nonut` от main (после мержа #86 и
#88): сервер — `themes.py` (тема 11 → "nonut", `NONUT_SKINS`,
`abstinence_stats`), 11 retired хеллоуинских + 11 новых (d109…x119),
`/me.abstinence`, новый ролик `intro.mp4` (Grok, 720p, 10 с, 22 МБ,
H.264+AAC, moov в начале — заставка снова у всех); десктоп 2.3.19 —
`NonutDecor.tsx`, 🍆 у сезона и в карточке финала, **обычная иконка
вернулась** (`git checkout v2.3.15 -- client/assets`); мобилка по OTA —
`NonutDecor.tsx`, CHANGELOG_ID 2026-11-01; PWA-иконки тоже обратно из
v2.3.15, `public/favicon.ico` удалён (снова генерится из app.json;
нативная иконка APK не менялась). Кривую уровней оставили: топ октября
4820/3290/2610 ⛽ = уровни 27/21/19 — потолок 30 не взял никто, растяжка
работает (хозяин спросил «пересмотреть?» — ответ: не нужно). Деплой:
сервер по таблице, тег v2.3.19, PWA по команде из таблицы (иконки),
натив — OTA сам. Проверка: scratchpad `test_november.py`,
`test_november_api.py`, `pw/shot_november.js` (десктоп против
`run_november_server.py` — uvicorn «как 5 ноября» с патчем
`current_season` и `datetime` в api.compendium, сид `seed_november.py`).
**«Рождество» — сезон декабря-2026** (хозяин 01.12: «задания в стиле
Рождества + новые, иконку рождественскую, тематику внутри, новое видео
пришлю»). Ветка `claude/hopeful-mccarthy-CNAWA-xmas` от main (после #95):
сервер — `themes.py` (12 → "xmas", `XMAS_SKINS` ~88, `advent_stats`),
11 retired ноябрьских + 11 новых (d120…x130, `WINTER_HEROES`),
`/me.advent`; десктоп 2.3.20 — `XmasDecor.tsx` (адвент-календарь + снег),
🎄 у сезона и в карточке финала, **рождественская иконка** (лаймовая G в
колпаке Деда Мороза, сугроб, снежинки; SVG — scratchpad `icon-xmas.html`
→ `pw/render_icon.js` (PNG 16…1024, прозрачные углы) → `make_ico.js`;
положено в `client/assets/icon.png|ico`, PWA `mobile/public/icon-192/
512.png`, `apple-touch-icon.png` (180) и `public/favicon.ico`; нативная
иконка APK не менялась — app.json не трогаем); мобилка по OTA —
`XmasDecor.tsx`, CHANGELOG_ID 2026-12-01. Новый ролик хозяин обещал
прислать — до него `intro.mp4` прежний. **Нативная иконка Android —
тоже рождественская с 0.9.3 (хозяин 22.12 «можем иконку на телефоне
тоже новогоднюю»)**: `mobile/assets/icon.png` и `splash.png` — та же
плитка 1024 со скруглениями, `adaptive-icon.png` — ОТДЕЛЬНЫЙ рендер
(scratchpad `icon-xmas-adaptive.html` = фон на весь холст без
скруглений + рисунок, ужатый к центру `scale(0.64)`: лаунчер режет
края маской, видимая зона ~66%, иначе колпак и снежинки уходили под
обрез; проверка масок — `pw/mask_shot.js`); versionCode 12,
runtimeVersion остался 9 — иконка JS не касается, OTA ходит в обе
сборки. Новый APK = «обнови меня» у всех. Обычная иконка в январе —
снова `git checkout v2.3.15 -- client/assets mobile/public
mobile/assets` + удалить `public/favicon.ico` + бамп version/versionCode
(натив — опять только APK). **На январь-2027 хозяин решил (30.12)
рождественскую иконку, гирлянды и снег ОСТАВИТЬ** — ветка
`claude/hopeful-mccarthy-CNAWA-newyear` (PR #124): тема "newyear", 74
новых задания из 108, `NEWYEAR_SKINS`, декор ровно декабрьский (хозяин:
«оформление оставь как в декабре»), десктоп 3.1.9, мобилка OTA
(CHANGELOG_ID 2026-12-31). Новый ролик-заставку хозяин прислал 30.12
(720p, 10 с, H.264 High + AAC, moov в начале, 21 МБ) — лежит в
`server/assets/compendium/intro.mp4`; **декабрьский переложен в
`intro_2026-12.mp4` — сезонный override**: синк в main.py берёт
`intro_<текущий сезон>.mp4`, если есть, иначе `intro.mp4`, и гоняется
при старте + cron 21:01 UTC (00:01 МСК) ежедневно, при подмене сбрасывая
кэш `intro_version` (`api.compendium.reset_intro_version`) — так ролик
залит заранее, а показывается с 1 января, и заставка у всех по разу.
В феврале override можно удалить (новогодний останется дефолтом, пока
хозяин не пришлёт следующий). Сгенерированный кодом запасной вариант —
scratchpad `intro/intro_ny.mp4` (canvas `intro.html` + `sound.py` +
`render.js`), не использован. Проверка: scratchpad `test_december.py` (55, движок
без БД: предикаты зовутся напрямую через `BY_ID[id].check` — ежедневки/
недельки в evaluate_match ходят только через ротацию), `test_december_api.py`
(11, /me: тема, advent, шкурки, бинго без ноябрьских), `pw/shot_december.js`.
PR #96 смержен и выпущен v2.3.20; «ещё гирлянд и сугробов» + «чуть
больше» + новый ролик — там же. **«Ёлка»** (хозяин 01.12, см. раздел
`tree.py`) — ветка `claude/hopeful-mccarthy-CNAWA-tree` от main:
сервер (миграция 0018) + десктоп 2.3.21 + мобилка по OTA (CHANGELOG_ID
2026-12-02). Деплой: сервер по таблице, тег v2.3.21, PWA по команде из
таблицы, натив — OTA сам.
**Баг «свой титул по одной букве»** (жалобы друзей, хозяин 02.12 — в
PR #98): в `CosmeticsTab` обоих клиентов строка `Row` была объявлена
ВНУТРИ компонента — новый тип на каждый рендер, каждая буква (setState
customTitle) перемонтировала строку вместе с полем ввода, фокус слетал.
`Row` вынесен на уровень модуля (десктоп `CompendiumPage.tsx`, мобилка
`CompendiumScreen.tsx`, `lvl`/`theme` пропсами). Правило: компоненты с
полями ввода или состоянием НЕ объявлять внутри других компонентов
(тот же класс — `Btn/Panel/Label` в `XmasTreeTab.tsx`, вынесены там же).
Проверка: scratchpad `pw/title_focus.js` (набор «Снежный барон» по
буквам — значение целиком, фокус на месте).
Осталось:
−2. **Баг с трофеями, «которые сам пишешь»** (хозяин 01.12, без
   подробностей — уточнить, что именно: скорее всего «свой титул»
   (`custom_title`, косметика ур.19, см. api/compendium.py) — как он
   показывается в полке трофеев / таблице сезона / чате; выяснить шаги
   воспроизведения и где ломается — десктоп, мобилка или сервер).
−1. **Тамагочи** (хозяин 01.12 «как тебе функционал?» → «добавь в
   бэклог»). Предложенный дизайн: ОДИН общий питомец на компендиум-чат
   (не личный), кормят победы и задания, фид 10+ смертей — «отравился»,
   abandon — депрессия на сутки; сытость падает раз в сутки, неделя без
   еды — смерть с гробиком в чат и причиной, воскрешение за газ всем
   чатом; растёт по уровню (яйцо → зверёныш → взрослый → ветеран), вид
   по «рациону» (саппорт-победы/килы/фид); голос — через b-AI-darka
   (ai.py уже умеет говорить в характере): просит есть, комментирует
   итоги; кормление/наряды за газ. Показывать карточкой в шапке чата и в
   Гандолиуме, события — карточками в чат как у заданий. Без пушей
   «покорми» и без требования заходить каждый день. Оценка 2–3 дня,
   сервер + оба клиента, без нового APK. Открытый вопрос хозяину: общий
   или личный (я за общий).
0. **Rust по аналогии с Дотой** (вопрос хозяина 23.11, не решено): у Раста
   нет OpenDota; источники — Steam-присутствие (gameid 252490, тот же
   GetPlayerSummaries) + `/rust`-созыв, накопительные Steam-статы Раста
   (GetUserStatsForGame: убийства/смерти/хедшоты/дерево/камень… — задания
   по приросту между опросами, нужны открытые «подробности игр» в Steam),
   Battlemetrics для серверов. Открытые вопросы: минимум или полноценно,
   общий газ или отдельный, один сервер или вайпы, Steam ID хозяина для
   проверки видимости статов.
1. По желанию: тот же шрифт Twemoji в PWA (web-сборка мобилки) — на
   нативном андроиде эмодзи всё равно системные.
2. ~~«Кружки»~~ — сделаны 22.12 (см. `app/circles.py`): 30 с, 480p, срок
   жизни файла 21 день с плиткой «Всё куку».
3. **Тамагочи** (хозяин 02.12 «добавь в бэклог», после вопроса «как тебе
   функционал тамагочи?»): питомец в Гандолиуме, кормится газом/катками,
   детали не обсуждались — перед стартом задать вопросы (общий или свой,
   что с ним происходит при фиде, умирает ли).

ОТКЛОНЕНО хозяином: «страховка от дна» (сжечь газ и стереть анти-ачивку) —
анти-ачивки ВЕЧНЫЕ, «пусть будут напоминанием» :)
