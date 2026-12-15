# Известные ошибки перевода: слово «раздача»

Машинный перевод английского «releases»/«picks» дал в семи паках слова про руки, подарки, договоры и сигналы.
Пользователь этих языков видит в библиотеке и настройках бессмыслицу: «найдите ручных работников на сезон», «следите за подарочными кампаниями», «договоры (5)».

Список строит тот же детектор, что и тест-фиксатор `tests/i18n/releaseTerms.test.ts` (те же маркеры, тот же обход с выравниванием множественных форм), поэтому число здесь и в тесте совпадает.

## Как править

1. Термин брать из этого же словаря: в не битых ключах «раздача» уже переведена верно - az `paylama`, hy `թողարկում`, kk `тарату`, ky `таратуу`, tg `тақсимот`, tk `paýlaşma`, uz `tarqatish`.
2. Править построчно и с падежами: механическая подмена слова даёт новую волну брака (именно так он и появился).
3. В том же ПР уменьшить `BASELINE` в `tests/i18n/releaseTerms.test.ts` на число исправленных групп - фиксатор следит, чтобы их количество только уменьшалось.

Грузинский (`ka`) в этот список не входит: слово `ხელი` значит и «рука», и «вручную», поэтому любой маркер по нему либо глушит реальный брак, либо ругается на правильный текст. Строки `ka` стоит смотреть глазами по-русски, фиксатор их не защищает.\n\nВсего групп: 124 - азербайджанский 23, армянский 43, казахский 11, киргизский 11, таджикский 8, туркменский 14, узбекский 14.
Это нижняя граница: детектор намеренно ловит только однозначные слова, единичные «рука» (əl, кол, қол, даст, el, qo'l) не входят, потому что встречаются внутри обычных слов.

## азербайджанский (`az`) - 23

| ключ | по-русски | сейчас |
|---|---|---|
`filters.show` | Показать {n} раздачу Показать {n} раздачи Показать {n} раздач | Əli göstər {n} {n}-in əllərini göstər
`settings.tvSearchHint` | Телевизор ищет раздачи через этот телефон | TV bu telefon vasitəsilə siqnal axtarır.
`settings.followNew` | Следить за новыми раздачами | Yeni hədiyyə kampaniyalarını izləyin
`series.releaseDeleteCurrentAsk` | Вы смотрите эту раздачу: «{name}». Удалить её? Просмотр продолжится в «{keeper}», отметки перейдут туда. | Hal-hazırda bu əli görürsünüz: '{name}'. Onu silmək istəyirsinizmi? Oyun '{keeper}' ünvanında davam edəcək və markerlər ora köçəcək.
`series.releasesHintOk` | OK - открыть раздачу | OK - əli aç
`series.releasesBtn` | Раздачи · {n} | Müqavilələr · {n}
`notify.newTorrents` | {n} новая раздача {n} новые раздачи {n} новых раздач | {n}nun yeni əli {n}nun yeni paylamaları
`notify.newReleaseEpisodes` | Новая раздача на {source}: серии {all}. У вас {have}. | {source}-də yeni əl: {all}-in əli. Sizdə {have} var.
`tv.want.addedPhone` | Добавлено в «Хочу посмотреть» - OMP на телефоне сообщит о раздачах | 'I want to watch' siyahısına əlavə etdikdə - mobil telefonunuzdakı OMP sizə hədiyyə kampaniyaları barədə bildiriş göndərəcək
`tv.want.connectPhone` | Подключите телефон, чтобы получать сообщения о раздачах | Pulsuz hədiyyələr haqqında bildirişlər almaq üçün mobil nömrənizi qeydiyyatdan keçirin
`tv.title.findShort` | найти раздачи | Əlləri tapın
`tv.better.which` | Какую раздачу улучшить? | Hansı əli yaxşılaşdırmalıyam?
`titleCard.findTorrents` | Найти раздачи | Əlləri tapın
`titleCard.findSeason` | Найти раздачи на сезон | Mövsüm üçün əl işçiləri tapın
`torrent.better.searchAll` | Искать все раздачи | Bütün əlləri axtar
`search.kind.filterLabel` | Тип раздачи | Müqavilənin növü
`nav.releaseChangeAria` | Сменить раздачу: сейчас {name} | Əli dəyişdirin: hazırda {name}
`nav.releasesCount` | Раздачи ({n}) | Müqavilələr ({n})
`news.replaceAria` | Заменить раздачу: {title} | Əli əvəz edin: {title}
`news.noFindingsMatch` | Среди найденных раздач совпадений нет | Tapılan əllər arasında heç bir uyğunluq yoxdur
`news.calFindAria` | Найти раздачи: {title} | Əlləri tapın: {title}
`news.calSearchTorrents` | Искать раздачи | Əllər üçün axtarış
`now.noRelease` | Этой раздачи нет в «Моих» | Bu əl 'Əllərimdə' deyil

## армянский (`hy`) - 43

| ключ | по-русски | сейчас |
|---|---|---|
`filters.show` | Показать {n} раздачу Показать {n} раздачи Показать {n} раздач | Ցուցադրել ձեռքը {n} Ցույց տալ {n}-ի ձեռքերը
`settings.tvSearchHint` | Телевизор ищет раздачи через этот телефон | Հեռուստացույցը այս հեռախոսի միջոցով ազդանշան է փնտրում։
`settings.followNew` | Следить за новыми раздачами | Ուշադրություն դարձրեք նոր նվերների առաջարկներին։
`series.notInRelease` | нет в раздаче | ոչ ձեռքում
`series.alreadyHave` | Такая раздача уже есть: {info} | Արդեն կա այսպիսի ձեռք՝ {info}
`series.releaseDeleteCurrentAsk` | Вы смотрите эту раздачу: «{name}». Удалить её? Просмотр продолжится в «{keeper}», отметки перейдут туда. | Դուք ներկայումս դիտում եք այս ձեռքը՝ «{name}»։ Ուզու՞մ եք այն հեռացնել։ Խաղը կշարունակվի «{keeper}»-ում, և նշիչները կտեղափոխվեն այնտեղ։
`series.releaseDeletePlaying` | Эта раздача сейчас играет на ТВ. Удалить её можно после остановки. | Այս ձեռքը ներկայումս ցուցադրվում է հեռուստացույցով։ Դուք կարող եք այն ջնջել, երբ այն ավարտվի։
`series.releaseDeleteBusy` | Подождите, предыдущая раздача ещё удаляется | Մնացեք, նախորդ ձեռքը դեռ մաքրվում է։
`series.releasesHintOk` | OK - открыть раздачу | Լավ - բացիր ձեռքը
`monitor.replace.sameTorrent` | Это та же раздача, заменять нечего. | Դա նույն ձեռքն է; փոխարինելու ոչինչ չկա։
`monitor.replace.oldUnreadable` | Данные раздачи не удалось прочитать. Старая раздача осталась. | Ձեռքի տվյալները չկարողացան կարդալ։ Հին ձեռքը մնում է։
`monitor.replace.newUnreadable` | Данные новой раздачи не удалось прочитать. Старая раздача осталась. | Նոր ձեռքի տվյալները հնարավոր չեղավ կարդալ։ Հին ձեռքը մնում է։
`monitor.replace.historyFailed` | Не удалось перенести историю в новую раздачу. Старая раздача осталась. | Պատմությունը հնարավոր չէ փոխանցել նոր ձեռքին։ Հին ձեռքը մնում է։
`monitor.sub.notifyHint` | о каждой новой раздаче | յուրաքանչյուր նոր ձեռքի համար
`monitor.replaceSheet.other` | Другая раздача | Մյուս ձեռքը
`notify.newTorrents` | {n} новая раздача {n} новые раздачи {n} новых раздач | {n} նոր ձեռք {n}-ի նոր բաշխումներ
`notify.newReleaseEpisode` | Новая раздача на {source}: серия {all}. У вас {have}. | Նոր ձեռք {source}-ում՝ {all}։ Դուք ունեք {have}։
`notify.newReleaseEpisodes` | Новая раздача на {source}: серии {all}. У вас {have}. | Նոր ձեռք {source}-ում՝ {all}-ի ձեռքը։ Դուք ունեք {have}։
`player.anotherRelease` | Другая раздача | Մյուս ձեռքը
`player.errNoSeeders` | Нет раздающих - раздача сейчас недоступна. Попробуйте другую раздачу. | Դիլերներ չկան - այս ձեռքը ներկայումս մատչելի չէ։ Խնդրում ենք փորձել մեկ այլ ձեռք։
`viewer.errSeeds` | Мало сидов или их нет. Раздача не стартует. Возьмите другую раздачу или повторите. | Խաղացողների թիվը չափազանց քիչ է կամ նրանք ընդհանրապես բացակայում են։ Ձեռքը չի սկսվի։ Խնդրում ենք ընտրել մեկ այլ ձեռք կամ փորձել կրկին։
`tv.want.addedPhone` | Добавлено в «Хочу посмотреть» - OMP на телефоне сообщит о раздачах | «I want to watch»-ին ավելացնելուց հետո՝ ձեր բջջայինի OMP-ը կտեղեկացնի ձեզ նվերների մասին։
`tv.want.connectPhone` | Подключите телефон, чтобы получать сообщения о раздачах | Գրանցեք ձեր բջջային համարը՝ անվճար նվերների մասին ծանուցումներ ստանալու համար։
`tv.title.findShort` | найти раздачи | Գտնել ձեռքեր
`tv.better.which` | Какую раздачу улучшить? | Որ ձեռքն եմ պետք է բարելավեմ?
`tv.better.hintOk` | ОК - выбрать раздачу | Լավ՝ ընտրեք ձեռք
`discover.trackerAsk` | Нужна конкретная раздача? | Ձեզ հատուկ ձեռք՞ է պետք։
`titleCard.findTorrents` | Найти раздачи | Գտնել ձեռքեր
`titleCard.findSeason` | Найти раздачи на сезон | Գտեք ձեռքեր սեզոնի համար
`torrent.better.none` | Лучше вашей раздачи ничего не нашлось | Ձեր ձեռքից լավագույնը ոչինչ չի գտնվի։
`torrent.better.searchAll` | Искать все раздачи | Բոլոր ձեռքերը փնտրել
`torrent.better.failLogin` | Сайт не отдал раздачу - нужен вход в {site}. Ваша раздача не тронута. | Կայքը չի վերադարձրել ձեռքը - պետք է մուտքագրեք {site}։ Ձեր ձեռքը մնում է անփոփոխ։
`torrent.better.untouched` | Ваша раздача не тронута. | Ձեր ձեռքը անփոփոխ է մնում։
`add.findRelease` | Найти раздачу | Գտեք ձեռք
`nav.releaseChangeAria` | Сменить раздачу: сейчас {name} | Փոխեք ձեռքը: ներկայումս {name}
`nav.releasesTitle` | Другая раздача | Մյուս ձեռքը
`nav.releasesFind` | Найти другую раздачу | Գտիր մեկ այլ ձեռք
`news.replaceAria` | Заменить раздачу: {title} | Փոխարինել ձեռքը: {title}
`news.foundReleases` | Найденные раздачи | Գտնվել են ձեռքի պատմություններ
`news.calWatchAria` | Смотреть найденную раздачу: {title} | Դիտեք ձեռքով գտածը՝ {title}
`news.calFindAria` | Найти раздачи: {title} | Գտեք ձեռքեր: {title}
`news.calSearchTorrents` | Искать раздачи | Ձեռքեր փնտրել
`now.noRelease` | Этой раздачи нет в «Моих» | Այս ձեռքը «Իմ ձեռքերում» չէ

## казахский (`kk`) - 11

| ключ | по-русски | сейчас |
|---|---|---|
`settings.tvSearchHint` | Телевизор ищет раздачи через этот телефон | Теледидар осы телефон арқылы сигнал іздеп жатыр.
`settings.followNew` | Следить за новыми раздачами | Жаңа сыйлықтарға назар аударыңыз
`tv.want.addedPhone` | Добавлено в «Хочу посмотреть» - OMP на телефоне сообщит о раздачах | «Көруді қалаймын» тізіміне қосылғанда - ұялы телефоныңыздағы OMP сізге сыйлықтар ұтыс ойындары туралы хабарландыру жібереді.
`tv.want.connectPhone` | Подключите телефон, чтобы получать сообщения о раздачах | Тегін сыйлықтар туралы хабарландырулар алу үшін ұялы нөміріңізді тіркеңіз
`tv.title.findShort` | найти раздачи | Қолдарды табу
`titleCard.findTorrents` | Найти раздачи | Қолдарды табу
`titleCard.findSeason` | Найти раздачи на сезон | Маусымға қолдарды табыңыз
`torrent.better.searchAll` | Искать все раздачи | Барлық қолдарды іздеу
`news.noFindingsMatch` | Среди найденных раздач совпадений нет | Табылған қолдар арасында сәйкес келетіндер жоқ
`news.calFindAria` | Найти раздачи: {title} | Қолдарды табу: {title}
`news.calSearchTorrents` | Искать раздачи | Қолдарды іздеу

## киргизский (`ky`) - 11

| ключ | по-русски | сейчас |
|---|---|---|
`filters.show` | Показать {n} раздачу Показать {n} раздачи Показать {n} раздач | Колуңду көрсөт {n} {n}дун колдорун көрсөтүңүз
`settings.tvSearchHint` | Телевизор ищет раздачи через этот телефон | Телевизор бул телефон аркылуу сигналды издеп жатат.
`settings.followNew` | Следить за новыми раздачами | Жаңы белектерди байкап туруңуз
`tv.want.addedPhone` | Добавлено в «Хочу посмотреть» - OMP на телефоне сообщит о раздачах | «Көргүм келет» тизмесине кошулду - мобилдик түзмөгүңүздөгү OMP сизге белектер жөнүндө кабарлайт
`tv.want.connectPhone` | Подключите телефон, чтобы получать сообщения о раздачах | Белектер тууралуу эскертүүлөрдү алуу үчүн уюлдук номериңизди каттаңыз
`tv.title.findShort` | найти раздачи | Колдорду тап
`torrent.better.searchAll` | Искать все раздачи | Бардык колдорду издөө
`news.noFindingsMatch` | Среди найденных раздач совпадений нет | Табылган колдордун арасында дал келгендери жок.
`news.calFindAria` | Найти раздачи: {title} | Колдорду табыңыз: {title}
`news.calSearchTorrents` | Искать раздачи | Колдорду издөө
`now.noRelease` | Этой раздачи нет в «Моих» | Бул кол «Менин колдорумда» эмес

## таджикский (`tg`) - 8

| ключ | по-русски | сейчас |
|---|---|---|
`settings.tvSearchHint` | Телевизор ищет раздачи через этот телефон | Телевизор тавассути ин телефон сигналро меҷӯяд.
`tv.title.findShort` | найти раздачи | дастҳоро ёбед
`titleCard.findTorrents` | Найти раздачи | Дастҳоро ёбед
`news.foundReleases` | Найденные раздачи | Таърихи дастҳо ёфт шуд
`news.noFindingsMatch` | Среди найденных раздач совпадений нет | Дар байни дастҳое, ки пайдо шуданд, мувофиқат нест.
`news.calFindAria` | Найти раздачи: {title} | Дастҳоро пайдо кунед: {title}
`news.calSearchTorrents` | Искать раздачи | Ҷустуҷӯ барои дастҳо
`now.noRelease` | Этой раздачи нет в «Моих» | Ин даст дар «Дастҳои ман» нест

## туркменский (`tk`) - 14

| ключ | по-русски | сейчас |
|---|---|---|
`filters.show` | Показать {n} раздачу Показать {n} раздачи Показать {n} раздач | Eli görkez {n} {n}-iň ellerini görkez
`settings.tvSearchHint` | Телевизор ищет раздачи через этот телефон | TV bu telefon arkaly signal gözleýär.
`settings.followNew` | Следить за новыми раздачами | Täze sowgatlar üçin gözüňizi açyk saklaň
`tv.want.addedPhone` | Добавлено в «Хочу посмотреть» - OMP на телефоне сообщит о раздачах | 'Men synlamak isleýän' sanawyna goşuldy - mobil telefondaky OMP size mugt sowgatlar barada habar berer.
`tv.want.connectPhone` | Подключите телефон, чтобы получать сообщения о раздачах | Bäsleşiklerde mugt sowgatlar barada bildirişleri almak üçin mobil nomeriňizi hasaba aldyryň.
`tv.title.findShort` | найти раздачи | Elleri tap
`titleCard.findTorrents` | Найти раздачи | Elleri tap
`titleCard.findSeason` | Найти раздачи на сезон | Möwsüm üçin elleri tap
`torrent.better.searchAll` | Искать все раздачи | Ähli elleri gözläň
`search.kind.filterLabel` | Тип раздачи | Şertnama görnüşi
`news.noFindingsMatch` | Среди найденных раздач совпадений нет | Tapylan eller arasynda gabat gelýän ýok.
`news.calFindAria` | Найти раздачи: {title} | Elleri tapyň: {title}
`news.calSearchTorrents` | Искать раздачи | Eller üçin gözleg
`now.noRelease` | Этой раздачи нет в «Моих» | Bu el 'Meniň Ellerimde' däl.

## узбекский (`uz`) - 14

| ключ | по-русски | сейчас |
|---|---|---|
`filters.show` | Показать {n} раздачу Показать {n} раздачи Показать {n} раздач | Qo'lni ko'rsating {n} {n} qo'llarini ko'rsating
`settings.tvSearchHint` | Телевизор ищет раздачи через этот телефон | TV ushbu telefon orqali signal izlamoqda.
`settings.followNew` | Следить за новыми раздачами | Yangi sovg'alarni kuzatib boring
`series.releasesBtn` | Раздачи · {n} | Shartnomalar · {n}
`tv.want.addedPhone` | Добавлено в «Хочу посмотреть» - OMP на телефоне сообщит о раздачах | 'Tomosha qilmoqchiman' ro'yxatiga qo'shildi - mobil telefoningizdagi OMP sizni sovg'alar haqida xabardor qiladi
`tv.want.connectPhone` | Подключите телефон, чтобы получать сообщения о раздачах | Sovg'alar haqida bildirishnomalarni olish uchun mobil raqamingizni ro'yxatdan o'tkazing
`tv.title.findShort` | найти раздачи | Qo'llarni toping
`titleCard.findTorrents` | Найти раздачи | Qo'llarni toping
`titleCard.findSeason` | Найти раздачи на сезон | Mavsum uchun qo'llarni toping
`torrent.better.searchAll` | Искать все раздачи | Barcha qo'llarni qidiring
`search.kind.filterLabel` | Тип раздачи | Shartnoma turi
`news.noFindingsMatch` | Среди найденных раздач совпадений нет | Topilgan qo'llar orasida mos keladiganlari yo'q.
`news.calFindAria` | Найти раздачи: {title} | Qo'llarni toping: {title}
`news.calSearchTorrents` | Искать раздачи | Qo'llarni qidirish

