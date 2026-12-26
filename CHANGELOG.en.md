# Changes

<!-- Markers [phone] [tv] [lg] [atv] [tech]: see docs/changelog-markers.md. [tech] bullets are technical or admin-only and never reach users. -->

The English translation covers the latest versions only; the full history (in Russian) is in [CHANGELOG.md](CHANGELOG.md).

## 0.30.8-beta.1

- The built-in TorrServer is updated to MatriX.153

## 0.30.7

- [phone] "Continue watching" on the phone now also shows the shows watched only on the TV: a TorrServer mark gets a card with its episode and position, although it stores neither a duration nor a time. Such a row used to vanish from the row silently, so the way back into an episode existed only on the device that played it

## 0.30.6

- [phone] The account can now be deleted inside the app: Settings → Account → "Delete account", with a confirmation. Gone are the account, its subscriptions, the codes of bound devices, tokens, synced positions and the support thread; playback positions on the phone and on your TorrServer stay, and payment details are kept for five years as accounting requires, de-personalized after the deletion. Before this a person had to write to the bot or by email

- "Continue watching" no longer depends on the random order TorrServer answers with: among the server marks of one show the episode that is further by season and number in the file name is picked, not whichever happened to come first. Local history still outranks a server mark: the server stores neither a time nor a duration, and a row with those zeros would simply vanish from "Continue watching"

- On Azerbaijani, Armenian, Georgian, Kazakh, Kyrgyz, Tajik, Turkmen and Uzbek, the playback-stats switch in Settings no longer talks about "improving recruitment" or about "hands": it is again what it is - help improve which releases are picked. The word used for a release in each of those languages is the one the same dictionary already uses where the translation is correct

- [tech] No long dashes are left in the text of the apps, the site, billing and the scripts: 2558 of them in 85 files, almost all from machine translation. `tests/i18n/dashes.test.ts` keeps it that way; the exemptions are a dash inside a regex character class, test data lines marked `dash-ok` and captured tracker pages under `fixtures`

## 0.30.5

- [phone] Settings have a "Privacy policy" row: it is always visible and opens the Russian page (in every other interface language the English one). The policy itself now has sections on data categories with purposes and retention terms and on how to delete your data - without them the store rejected the version
- [phone] The "Sync" switch in Settings now does what it says: before, it only stopped exchanging saved lists, while the server copy of progress - the film or series title and the position - kept going to the server on every view. With sync off that copy is neither sent nor requested; local progress and TorrServer marks work as before. The separate "Help improve picks" switch stays as it is: it covers the viewing statistics OMP apps use to compare releases
- [tech] The phone has a store build (`npm run android:sync-store`, flag `__STORE_BUILD__`): without the News tab, tracker screens, subscriptions, TorrServer download and in-app APK install; search stays limited to the user's own library, and the user's series and files keep opening - for publishing in a store that forbids those functions. Regular builds are unchanged
- [tech] Hosted macOS runners are switched off in the desktop workflow (`MACOS_RUNNERS: 'false'` in the changes job): the job waited about 15 minutes in the queue and was taken as cancelled with zero executed steps - both smoke and packaging, on three pull requests and on a push to main. Desktop releases are paused, so `macos-latest` is out of the smoke matrix, `package-macos` is gated by the flag, and `queue-stores` no longer waits for its success. Store channels are now gated per platform: `planRelease` builds each channel's manifests from its own asset (no DMG skips only Homebrew, while winget, Scoop, Flatpak and Snap still update) instead of giving up on all of them

## 0.30.5-beta.7

- [phone] "Check now" no longer blames the sites when the check itself broke or the phone has no network: it now says what actually happened
- [tech] If the phone's storage refused a find, that find is not marked seen and is not sent to Telegram: the next check finds it again. "Check now" says the check did not finish, and the log names the key storage would not take
- [tech] Desktop builds are paused: a pull request that changes the shared UI (`src`, `mobile`, `design`) no longer runs the smoke matrix on Windows, macOS and Linux - only when desktop itself, its lockfiles or the workflow change. Push to main, tags and a manual run still build the whole matrix
- [tech] A refused storage write stopped being invisible: `saveJson` returns its status, and a key the storage would not take is logged once (`warn`) - it is now visible what will not survive a restart
- [phone] The result of a manual subscription check stays visible: leave the screen while it runs and coming back shows what it found or why it failed. Afterwards the button reads "Check again"
- [phone] Finds that could not reach Telegram without a network are no longer lost: the phone keeps them and sends them on the next cycle, and the OMP subscription screen shows how many the server accepted and how many still wait
- [tech] The card title rule ("a verified TMDB name, else the short release name") lives in one place now: `seriesTitle` and `filmTitle` in `src/lib/cleanNames.ts`. The "My" tile is covered by a test that never opens the torrent screen
- [phone] The device list in settings no longer lies: an empty list and an unreachable server both used to read "No other devices yet". A failure now says "Could not load". The rest of the sync behaviour is recorded in `docs/device-sync-audit.md`
- [phone] The "OMP account" row tells five states apart in one style: checking the sign-in, signed out, subscription active (green with a dot), subscription ended (it used to say "Signed in") and signed in with no paid period

## 0.30.5-beta.6

- [tech] The error log became readable: repeats of the same entry inside five minutes fold into one line with a counter (x84) instead of filling the 500-entry ring
- [tech] A failed background server poll is logged as warn, not error, and a server shows as a role: "built-in", a site name or a short tag. It is now clear which server does not answer, and addresses still never reach the log
- [tech] A log line in a crash report carries its time, and a span when the event repeated. Tapping an unreachable TV is no longer logged as an unhandled app error and no longer files a phantom crash in the admin panel
- Films in "My" are named by their TMDB title instead of the file name: the match is remembered and survives a restart and a language change
- [phone] When Telegram is switched on in a subscription, the phone reports its new finds to billing and the bot sends them to Telegram. A linked Telegram account and a paid OMP subscription are required
- TMDB episode titles are remembered across restarts too: the season list no longer waits on TMDB to show an episode name

## 0.30.5-beta.5

- [phone] The built-in TorrServer updates inside the app: it offers the build the app can install itself and no longer sends you to a GitHub release page
- [phone] When the wanted build is already downloaded but the server still runs the old one, "Update" restarts the server so it picks that build up

## 0.30.5-beta.4

- [phone] A manual problem report now attaches a screenshot of the current screen, so what the user saw becomes visible. The picture is sent only together with enabled diagnostics
- [tech] The Crashes admin screen shows the attached screenshot for the case that has one; frames that are not a real PNG or JPEG are never served, and only a full administrator can get them - a read-only session still sees the crash text as before
- [tech] The VPS stack pins its own TorrServer image to MatriX.152 (digest in ops/vps/docker-compose.yml)
- Desktop: on macOS and Linux the local server screen shows the TorrServer version of that platform instead of the Windows one. The platforms are pinned to different builds, and the app always reported the Windows version

## 0.30.5-beta.3

- The built-in TorrServer is updated to MatriX.152
- [tech] The Crashes screen became a triage tool: a status filter with counts, search by message, id, version and kind, sorting by frequency and by the number of devices, and each card shows first-seen, platforms and an hourly bar of the last day
- [tech] A crash card opens a window with its recent occurrences: the stack of the chosen one, a line filter, copy, a prefilled GitHub issue link and the accounts that hit it
- [tech] A crash no longer loses its stack: the stack, the platforms and the occurrences live on the group itself, so one spike can no longer push another group's log out of the shared 40-report ring and a known group never shows "no log"
- [tech] Escape closes the top window only: a confirmation over a crash log no longer closes both windows and no longer loses the chosen case and filter (the NUC and source logs had the same flaw)
- [tech] The automatic TorrServer and 2160 Player updates stopped hanging on a wait: the green-CI bar no longer also demands a result from a run that stays on manual approval forever

## 0.30.5-beta.2

- [phone] An ad card no longer crashes the phone app: our own view draws the rating stars, the ad markup cannot hold them
- [tech] The scheduled TorrServer update passes the type check again: the phone boot-screen test is fixed

## 0.30.5-beta.1

- [phone] "Sync now" in the "OMP account" section is its own row now, as wide and as tall as the rows next to it: it used to sit inside a grey row and left a blank gap on its right
- [tech] The download page is redesigned: dark theme with an orange accent, six platform cards, a Stable/Beta switch and a device helper. Versions, sizes and sha256 still come from the same feeds
- [tech] The download page has an SVG favicon from the already published assets/logo.svg: the browser no longer requests the missing /favicon.ico and no longer logs a console 404

## 0.30.4

- [tv] The launch screen logo got bigger: the mark now takes a fifth of the screen width, the same on 1080p and on 4K
- [tech] The pairing link and the language switcher on the site follow only omp-player.online: an address that merely starts with our domain no longer reaches the intent or the href
- [tech] The Telegram invoice description is turned into plain text in the right order: entities are restored first, then tags are cut, and the tag pass repeats until nothing is left, so a nested tag can no longer survive as markup
- [tech] Billing now writes all three of its feed attributes on every row, with neutral values where it has no opinion: the app keeps the first value of each name, so an omp_rank planted by a release can no longer override ours and there is no need to cut it out of somebody else's XML at all; the values are escaped and every billing answer carries `x-content-type-options: nosniff`
- [tech] The app accepts a community rank only inside the range billing itself ever sends (0..110000 including the 100000 pin band): a value planted by a release cannot buy more place than the most honest row has, and a pin keeps its priority
- [tech] A Postgres schema name for `search_path` is accepted only as a plain identifier: a quote, a space or a backslash in the name never reaches the server options

## 0.30.4-beta.3

- The "In library" mark, the poster search and the year line no longer mix a title up with a year: a release of "1917 (2019)" is dated 2019, and "Blade Runner 2049" is searched by its whole name
- [tv] Posters stay in the app's memory: scrolling back to a row no longer downloads it again, and the rows below the focus load ahead of time
- [phone] Posters in Discover and in a filmography are no longer re-downloaded when the person returns to a row they already saw
- The "In library" mark and the poster search see a series whose release reads "Title 1 season 1-8 episodes": the season tail is no longer part of the name
- [tv] Launching on the TV now shows the brand screen instead of a black frame: the OMP logo on the dark background while the app loads
- [lg] Launching on LG no longer flashes a light rectangle: the app icon sits on the brand background with no transparent corners
- [phone] Settings are even now: one gap between sections instead of double, the name of a row follows its icon, and the second line of a row is no longer centered
- [phone] "OMP account" is rebuilt: sections are stacks of rows like settings instead of a card inside a card, the subscription time and its price share one row, buttons and links sit at the edges of the block, and the promo code and its button share a row
- [phone] In the help, opening a question keeps its section heading on screen: a short section comes to the top whole, a long one moves only as far as the answer needs
- [phone] Covers are kept on the device between runs: grids do not download them again after a restart, and settings now show how much they weigh with a «Clear» button
- [tech] One reading of a release year instead of five different ones; when the indexer reports a year of its own, it is used
- [tech] A stalled poster request frees the prefetch worker after 15 s: two silent addresses no longer stop the rows ahead from loading
- [tech] The TV shell scale test waits for the scale to be applied instead of sleeping 30 ms: on a loaded runner it failed without anything being broken
- [tech] The torrent screen test drops the torrent write queue before every case: a write left by the previous test on the same hash hung "Rename" forever
- [tech] The desktop feed publish test got a 90 s budget: it cold-starts three PowerShell processes, which is over 30 s on a loaded Windows runner against 4 s locally
- [tech] The native player test unmounts the screen through act() instead of sleeping 60 ms: Preact runs unmount cleanups after paint, so on a loaded runner presence reporting still started after the screen closed

## 0.30.4-beta.2

- The "In library" mark no longer picks up the second work's English alias from a bundled release: a translation counts only while it follows its own title
- The "In library" mark no longer appears on a card whose name matches a release the person has already matched to another show: the TMDB id now outranks the name
- The card menu shows which release the "In library" mark points at, and offers "Not this series?" in the same place
- [phone] The remote keys are no longer too small to hit: the colour buttons, the round Back/Home/Menu, the seek buttons and play all have a minimum size, and on a short phone the room around them shrinks instead of the keys
- [phone] The remote's colour buttons are labelled - Red, Green, Yellow, Blue under the bars; before they were four bare strips
- [phone] The remote's "Power and IR" block is folded into one line and opens on tap - it used to take the deck's room; discovered network TVs are shown as a card with the MAC field full width and the keys in a row of their own
- [tech] CodeQL no longer reports files from node_modules as first-party (the SARIF is filtered before upload), and CI jobs now state their permissions
- [tech] Billing: a subscription code can no longer reach a page or a link as written - the /go/ page and the app link are built only from code characters, and the code itself is drawn uniformly from the alphabet
- [tech] The HTTP sync client test no longer relies on 20 ms: it waits until runV2 actually reaches fetch, so a loaded runner does not fail with "release is not a function"

## 0.30.4-beta.1

- The «In the library» mark in Discover no longer appears on cards whose title is merely listed with / inside one bundled release: the release counts for its own first title and for its translation in another script
- The "In library" mark and the library jump no longer confuse a film with a series release of the same name, or a release without a year with a remake of another year
- [phone] "Not this series?" on a release card no longer shows an empty list: it says it is searching, that nothing was found, or that the TMDB key is missing
- [phone] The audio and subtitle buttons on a release card sit in one row
- [phone] New "Show in the catalog" button opens the series or film page in the catalog: details and similar titles
- [phone] The phone launch screen is no longer empty: the OMP logo sits centered on the brand background, both in the Android 12+ system splash and while the interface loads
- [atv] The Android TV launch splash shows the OMP logo on the brand background
- [tv] Scrolling on the TV no longer stutters: the poster grid redraws four times less often, posters are asked in the size of the tile, the focus frame stopped animating its shadow, and the library list waits with its refresh while the focus is moving
- Screens open faster: the build no longer carries all 13 language packs at once, the interface language arrives as its own file
- [tech] Billing tests: two magnet-link tests now get 5 s instead of 1 s - the budget covers their store setup, not the 10 ms abort they wait for, and a slow runner used to time out

## 0.30.3

- [phone] RuStore build: no APK-install permission and no in-app self-update - updates arrive through the store. Releases publish to RuStore automatically; the sideload build from GitHub/site keeps one-tap install
- [phone] Sync reliably reapplies library changes after a restart and no longer moves Continue back when an older network response arrives after a newer one. When the network drops, offline and the queued change count are shown
- [phone] The account shows what is playing on your other devices: title, episode, position and pause. Continue here opens the same file on the phone at the same position. Nothing switches automatically
- [phone] Sync settings show the number of queued offline changes and a Synchronized confirmation
- The built-in TorrServer is updated to MatriX.151
- [tech] TorrServer: the image is pinned to the MatriX.151 digest - previously only torrserver.version changed and the server stayed on the old build
- [tech] Admin: the public bundle is rebuilt against the updated dependencies so CI matches the build to the committed tree again
- [tech] Dependencies: npm, cargo and gradle updates (dependabot)
- [tech] Android: sideload/rustore channel flavors, the rustore manifest removes REQUEST_INSTALL_PACKAGES; rustore-publish script and a release step upload the APK to RuStore and submit it for moderation

## 0.30.3-beta.3

- [phone] When the network drops, sync reports offline and the queued change count instead of a generic error

## 0.30.3-beta.2

- [phone] Sync reliably reapplies library changes after a restart and no longer moves Continue back when an older network response arrives after a newer one
- [phone] The account shows what is playing on your other devices: title, episode, position and pause. Continue here opens the same file on the phone at the same position. Nothing switches automatically
- [tech] Billing: /v2/sync/presence keeps playback state in process memory for 90 seconds, supports HTTP and WS, monotonic session sequences and explicit clear. Heartbeats are not written to Postgres
- [phone] Sync settings show the number of queued offline changes and a Synchronized confirmation
- [tech] The Sync V2 client uses an IndexedDB outbox, one device leader, HTTP resume and WebSocket mutations with reconnect. Tokens are sent only in the auth message, poison records are quarantined, and /v1 remains a fallback
- [tech] Billing: migration 022 adds revisions, a change log and idempotent mutation ids. POST /v2/sync accepts and returns changes, while the old /v1/sync keeps its response and writes through the shared mutation service
- [tech] Billing: /v2/sync/ws supports auth without a token in the URL, revision resume, mutations and a 25-second heartbeat. HTTP /v1 and /v2 changes are broadcast after PostgreSQL commit. Message and connection limits are enforced, and HTTP fallback remains available

## 0.30.3-beta.1

- The built-in TorrServer is updated to MatriX.151
- [tech] GitHub issues open through forms: bug, feature request, question. Blank issues are off. The link list has the site, email, the Telegram channel and the group
- [tech] SECURITY.md takes supported versions from the latest stable tag and a newer beta. When the beta is older than the stable tag, the file says there is no current beta. A release PR updates the lines: a beta through omp-release-bump (by hand and in the TorrServer and 2160 Player workflows), a stable release through omp-release-stable. The workflows do not push this file to main

## 0.30.2

- [tv] Embedded subtitles are read directly from MKV when TorrServer has no ffprobe. Tracks appear in the TV menu and in the phone remote. Large MKV clusters no longer leave an endless loading notice without text. Compressed PGS is inflated and keeps the correct timing

## 0.30.2-beta.3

- [phone] Buttons in the dark theme are no longer white: Sync now, Retry, Watch all, Cancel, and the screen-load retry. Earlier in the calendar is a plain header. Project page sits in the same row as Backup and the error log. Settings shows a short TV name: "LG OLED55C9 · webOS"
- [tv] When the first look at a file sees audio but no subtitles, the player asks again once playback has started and sends that list to the phone right away

## 0.30.2-beta.2

- [phone] Now on TV: a dark scrim and white text in the header, and a short TV name. Under the title, episode N and the TMDB name. Chapter controls are smaller than the previous and next episode buttons. Skip intro appears inside an opening, and the chapter list names an opening and an ending. The episode list drops raw file names, shows the shared release line once, a progress bar, and scrolls to the current episode. A next-episode card. While scrubbing, the chapter name sits next to the time
- [phone] A series page lists episode N or the TMDB title, with the release tail once above the list. The number sits next to the text, and the size stays on one line. A check replaces the green watched label. Continue shows the episode and the time. All episodes sits to the right of the heading. A long list has ranges and a jump to a number. Watch quality and Find in better quality have a short hint
- [tv] Embedded subtitles stay in the menu when the TV reports only some of them. PGS is drawn over the video. SRT and ASS are read from the file when the TV does not show them itself. An image track this TV cannot draw (VobSub) is labeled in the list. UTF-16 subtitles open. Arabic and Hebrew run right to left
- [phone] PGS and VobSub stay in the subtitle list even when the decoder did not mark them as supported. The name shows the format

## 0.30.2-beta.1

- [phone] Account sync shows how long ago the last exchange was ("2 min ago"), an error in red with Retry, and a Sync now button. The description opens the devices on this account. When the server does not allow sync, the switch is off and says it is available with a subscription. Sync uses the same device token as the other billing calls
- [tech] Billing remembers a device after a successful exchange in device_sync_seen (migration 020), even when it uploaded nothing. GET /v1/sync/devices reads that table. POST /v1/sync stays the same. A new billing image is required

## 0.30.1

- [tech] Watch history, progress, chosen audio, skip settings, a manual TMDB match, renames and monitoring flags stay on the device and work without TorrServer. The first launch copies them from the server once. Subscribers sync them through billing. An admin switch chooses subscribers only or everyone, and subscribers only is the default. Without a subscription the data stays on the device and sync stops

- [phone] A library series is more likely to match the right TMDB show: an exact title beats a title that only contains the word, for any short name, not one show. Season, episode length, popularity and 4K count. A rename searches again. "Not this series?" is on the torrent page too. "+ Season" searches the English and the local title
- [phone] Grouped source results show the TMDB poster, or the title's first letter when there is none
- [phone] Find another release opens search on the current season, with type Series and that release's quality. A complete series stays in the results
- [phone] A release has its own resolution chip: from the title (4K, 1080p, FHD, FHDR, 720p, HD, SD), from the indexer field, or from the season or episode size when neither names one. The same chip is on a library card. FHDR is 1080p and HDR, next to DV
- [phone] Search quality chips wrap onto the next line instead of being cut off. Releases of one season in different title languages share one group and one TMDB poster. A size written as text still yields a resolution chip
- [phone] Settings, Application: one card, the same width as the other sections. The version is shown in full. Tell friends has a chevron, like the rows next to it
- [phone] A long press on a Novelties poster opens the title, In library, Want to watch, Find torrents and Share
- [phone] Novelties: the header and the chips have a solid background. The search button does not cover the chips and looks the same while scrolling
- [phone] A series page lists the episode number and the TMDB title. With no title, only the number stays. Watch on phone and To episodes are normal buttons. The selected season stays fully in view, and the first chip is not cut off at the edge. More under a season overview names that season
- [phone] Mine: the space between the chips and Continue watching matches the space between sections. An empty title row takes no space
- [phone] On a series page, Change next to the dub opens the studios. When the tracks are not known yet, the app asks the server. If there are none, it says the tracks will be available after playback starts, with Retry. The info hint stays its own button
- [phone] Both episode lists match: the title on top, one or two lines, then a line with the duration on the left and the size on the right, then the progress bar. "59 min" does not split. A chosen season does not repeat the season name. Skip and Monitoring use the usual gap
- [phone] Now on TV, the mini player, the next-episode card, the episode sheet and the TV player show the TMDB episode title ("episode 1 · title"). With no title, only the number stays. The phone sends that title when it starts playback on the TV

- [phone] Settings rows share one height inside grouped cards, and a row that opens a screen has a chevron. The update check no longer splits the card
- [phone] Help: "Did it help?" sits with Useful and Not useful, with a gap between them. The action under an answer is full width
- [phone] A Discover title that is already in the library has an In library button that opens that release
- [phone] The player next-episode card and the episode list show the episode code and the TMDB title. File names are left out. A quality badge sits on the right, and the title stays within two lines
- [phone] Several releases of one series that resolve to the same TMDB show are one card. The series card has "Not this series?": another match can be chosen and is remembered
- [phone] A film card shows the TMDB collection it belongs to, similar films, and "Watch all". Part order switches between the collection order and release year
- [phone] In My, a film or series is named without the release tail: "Loki", not "Loki (season 2: episodes 1-6 of 6) / Loki". Season and episodes stay on the line under the name. Raw titles already in the library are rewritten the same way, and the original string stays on the torrent, so the quality badge, the season and the better-quality check still see it. A name the person typed is not rewritten
- [tech] DHT sidecar: persistent routing table on a writable volume (DHT_STATE_FILE, rootfs stays read_only) - the node starts warm after a restart/idle instead of bootstrapping from scratch through filtered UDP ports; more real DHT seeder estimates. Stores only node ip:port:id, atomic write. Compose deploy needs agreement
- [phone] Tell friends is centred: a headline and the bonus note, a QR card, a code chip and a link row that copy, a friends card, and a full-width Share button. Copying shows a toast
- [phone] My and Discover can show a native Yandex ad on Android and iOS, in the same card. If Yandex has no ad, the own banner stays, then a normal card. History and search have no ads. Nothing changes until the admin switch is on
- [tv] A TV linked to a subscribed phone follows the subscription group: own banners at that group's frequency. The group is off by default
- [tech] Admin: Yandex Ads card (master switch, Android and iOS units, free and subscribed groups, own-banner fallback). Released apps ignore yandexAds. The privacy page names the Yandex Mobile Ads SDK and the advertising identifier. Needs a new billing image and a site deploy, on approval
- [phone] Remote: the Now on TV bar no longer covers the bottom keys. The playing title is one line under the TV name. The pad is smaller and shrinks to the screen height. On LG the pause button follows the player: if the video is already paused, the first tap resumes it. If the player stops answering, the TV button stays
- [phone] An omp://billing?code= link no longer activates a subscription automatically: the code is only prefilled in the field and activation takes the Connect button. Prevents binding the device without consent via a stray link
- [phone] Torrent search reads a year, season and episode from the query ("Loki 2023", "season 2 episode 3", "s02e03") and turns them into filters you can remove in one tap. It also searches the Russian, original and other TMDB titles, and retries without the year and the subtitle when nothing matches. Suggestions show a poster. A different year sits under "Show more". An episode is found in that episode and in the full season
- [tv] Torrent search reads the year, season and episode the same way, also searches the original title, and ranks a matching year, season and live seeds higher
- [phone] Source search: the plus button is now two buttons, Magnet and Torrent. Magnet opens the link field, Torrent picks a .torrent file
- [phone] Search filters, series: seasons come from the TMDB season count. A chip is shown only for a season that has releases, with that count (Season 2 · 14). A parsed season above the TMDB count is left out of the filter. Without TMDB, a season stays only when at least two releases name it. Season 0 is shown only when TMDB has specials and a release names them. Full season only stays
- [phone] Continue watching cards are compact: the width comes from the screen and at least four fit across. Each card shows the title, a series keeps its episode code, and the progress bar and play button stay. The Large / Tiles / Rows switch is gone from that header. A series tile shows the episode code as a yellow badge at the bottom of the poster
- [tech] Billing: when the pending link (80) or admin login (40) cap is full, a new start is refused (429) instead of evicting an older live token - a flood can no longer push out a legitimate pending link/login. Expired rows do not count toward the cap
- [tech] Billing: one account+device cannot stack unlimited votes across different file_index of the same torrent - new files beyond 100 per infohash are skipped (replacing an existing file is allowed). Protects the ranking and storage from inflation/spam
- [tech] Deploy: the on-server jacred/init.yaml (a bind mount with real API keys) is set to mode 600 - a fresh checkout ships it world-readable (644). Content is never overwritten and dry-run leaves permissions alone
- [tech] Billing: a flood of donate commands no longer grows state without bound - superseded draft/cancelled rows of the account are removed and cancelled rows older than 7 days are pruned; financial rows (pending/paid/refunded) are never touched
- [tech] Admin: Playwright checks login, every section, that a promo revoke is not sent before Yes, and that saving the rate still shows the subscription number. Donation and referral forms have component tests
- [tech] The developer mode banner test no longer waits on a requestAnimationFrame under fake timers: the render runs in the same turn as setState
- [tech] Admin: a person's card has one timeline of the subscription, devices, payments, donations, referrals and audit. The journal can filter price and rate changes and shows the old value, the new value, the source and who changed it. Selected people can be granted days or messaged, and selected promos can be revoked, after a confirm that states the count
- [tech] Admin: sections open through TanStack Router at /admin/<section>. Old ?tab= links move to the new address. The server serves the same page for every section
- [tech] Admin and billing: the only price is rubles in Settings. Stars, crypto and the YooMoney fee are computed from it by one rate book. A stale rate hides the method for donations and subscriptions. A rate can be pinned for a limited time with a reason, and the audit stores the old and new numbers. The refresh interval is set in Settings. Stored starsPrice and crypto* fields remain but new invoices ignore them. /v1/pay/crypto and bot invoices keep their shape, so no new app release is required

- [tech] Admin: the section stays in the address, one search covers Finance, Donations, Bot replies, donations, promos and referrals. Destructive actions share one confirm dialog. Referral statuses and audit labels are Russian. Narrow screens use a drawer. Empty NUC and Crashes screens explain themselves
- [tech] Monitoring: tracker site checks no longer probe non-public addresses - an indexer URL must be a public http(s) host; loopback, LAN, link-local, CGN and internal names are rejected. Prevents SSRF via a configured indexer
- [tech] Billing: sending codes over SMTP no longer allows an unencrypted fallback - ports other than 465 require STARTTLS (requireTLS), 465 uses implicit TLS. Prevents downgrade and sending the password/code in plaintext
- [tech] Billing: replaying an already-rotated refresh token inside the 60 s lost-response window no longer revokes the device's live token - the grace retry is allowed once, further replays are treated as a suspected clone. Hardens against hijack and DoS with a stolen old token
- [tech] Store channels: winget, Scoop, a Homebrew cask, Flatpak and Snap manifests, IzzyOnDroid metadata, and CI on a stable release. A step with a missing secret skips with a notice. First store submissions are not sent
- [tech] LG store build: the ipk appinfo sets requiredACG to network.query (the TV address, used to find the user's TorrServer). Homebrew Channel, Developer Mode and the settingsservice device-name call are left out of the store bundle. ipk icons are opaque on #181B22. Diagnostics, crash reports and ranking stats stay off in the store build until diagnostics are turned on in Settings. The settings hint says logs may still contain media titles. The site privacy policy and docs/lg-store-submission say the same. Drafts: Self Checklist and UX Scenario. A real TV smoke test is still required
- [tech] The GitHub Actions check, every 15 minutes, probes billing.omp-player.online (the root and /health) and omp-player.online. HTTP 5xx, including 530, and timeouts count as down; the billing root answers 404, which means the process is up. Three tries, 20s apart. Telegram only when a check goes down or recovers. State is stored in a GitHub issue labeled outage (the Actions cache was evicted, so dedupe did not hold). If the issue list cannot be read after 3 tries, Telegram is still sent and no new issue is opened
- [tech] LG Content Store build: the __STORE_BUILD__ flag (npm run build:store / package:store) disables public search and discovery - a player for the user's own TorrServer (catalog, M3U/HLS, playback) remains; regular builds are unchanged
- [tech] The developer mode expiry banner test is no longer flaky: after fake timers it deterministically waits for Preact's deferred rAF render, which had failed the full release test run

- [lg] "Extend mode" button in the TV settings and a catalog banner 3 days before the 1000-hour Developer Mode ends: they open Developer Mode, where Extend completes the renewal; the banner rechecks the deadline while the catalog is open so OMP stays on the TV
- [phone] "Update OMP on the TV": when the TV runs an older version, the install assistant offers "Update from the phone" - the same installer (LG - Developer Mode passphrase, Android TV - adb); "Update on the TV" stays next to it. Updating does not reset the developer mode reminder
- [tech] TV boot regression test: the phone launch must open the player even on the old WebView (SVG without dataset) and when the design runtime fails. The test reproduces the beta.11 incident and fails on pre-#431 code
- [tech] omp-player.online: a permanent privacy policy at /privacy (Russian) and /privacy/en (English), linked from the footer. Contact: ompplayerandroid@gmail.com and the Telegram links already in the footer. Deploy of site/ and both Caddyfiles is separate and needs approval

- [lg] "Watch on TV" from the phone works again on old webOS (WebView 53): the design runtime DOM walk threw on SVG icons without dataset and aborted app start before launch params applied, so the TV opened the catalog instead of the player. Launch params now apply before the design runtime, and a design runtime failure no longer aborts start
- [tech] TV: the old WebView no longer logs a reader.closed error on every periodic request (Chrome 53 rejects closed on releaseLock); the layout walk skips elements without dataset while path indices still count every child, so node ids match modern browsers

- [tech] TV: the journal records which launch params arrived from the phone (presence of server/action/open, no secrets) - diagnostics for "Watch on TV" when the TV opens the catalog instead of the player

- [phone] When the TV refuses a launch and OMP is absent from the TV's app list (webOS purges dev apps when the developer mode expires), the phone shows "No OMP on the TV" and offers the install assistant instead of a generic error
- [tech] Admin panel: prices and rates tidied. The "Prices and rates (ruble base)" group shows the effective subscription and extra-device prices in stars and crypto derived from the ruble base; "Stars" and "Crypto" are labelled as manual fallback tariffs. The auto rate on the "Donations" tab is now shared by subscriptions, devices and donations and shows a subscription preview. The server returns the preview in settings.rates.sub
- [tech] The auto rate applies to every payment, not only donations: the ruble tariffs (subscription and extra device) are the base. Stars and crypto (USDT/TON/BTC) are derived from rubles through the same rate book (CryptoPay/CBR/CoinGecko) with the same markup, max age and starUsd; manual tariffs and rates stay the fallback while auto is off or the rate is stale. Explicit asset prices no longer override a fresh auto rate. The book refreshes on the periodic tick and on donate taps; an unsupported or stale rate hides the method as before. donatePricing/ensureDonateRates renamed to paymentPricing/ensureRates
- [tech] Bot: CIS languages - uk, be, kk, ky, uz, tg, tk, hy, az, ka, ro (11 codes, prefix normalizeLang with regional variants). The template catalog and the UI strings are translated into all 13 languages with variable parity kept; the strict pickVariant default and the RU/EN identity are unchanged. Migration 017 widens the bot_copy.lang CHECK to 13 values. Admin panel: the reply constructor language list carries 13 languages, preview and variable samples follow the variant language. A new billing image is needed; deployment by agreement

- [tech] Seed monitoring, phase 3: crowd-sourced swarm counts from device signals. While playing or preloading, the app sees the real swarm through TorrServer (connected_seeders/active_peers) and reports the counts in the additive swarm field of the existing POST /v1/watch-signals (no new endpoint; device token, the "help improve picks" switch, the per-device signal rate limit). The database - migration 016 seed_crowd - stores only infohash, counts, timestamp and an irreversible device key (sha256 of the registry device row, the token's stable dev claim; never the token itself, never a telegram id); tracker addresses and personal data are neither stored nor logged. Anti-abuse: sanity caps on counts, batches of 20, device+hash dedup inside 10 minutes (server upsert and client; the client window starts only after the server accepted the batch, a failed delivery retries on the next flush without a storm, samples older than 10 minutes are dropped and never retried - the server stamps the receive time, stale counts cannot become a fresh estimate), the per-device rate limit. Aggregation is the median of the reports inside 24 hours, computed in SQL over the full set of each hash's reports (a popular hash cannot evict another one, sampling cannot change the threshold or the timestamp), an estimate needs >=2 distinct devices, and the aggregate carries the oldest contributing timestamp (a stale report cannot hide behind a fresh one); a single report is not an estimate. Merge in /v1/seed-check: tracker-verified (live) always wins; a fresh crowd (<=6 h, >=2 devices) beats bitmagnet, a stale crowd keeps the bitmagnet answer; source=crowd, estimate, ageMs; live/verified are never set from crowd, estimates never enter seed_probes or the background refresh selection. The aggregate read is fast (60 s cache, shared batch) and bounded by what is left of the 8 s budget. Client: "~N seeds · M leechers · from devices" (new crowdVia key ru/en), a valid zero keeps the crowd label too, ranked as an estimate below live; phone and TV share the path, the RPC forwards source/ageMs unchanged. Phases 1-2 are untouched: force-preserve, backoff, tracker whitelist, gate/SSRF, budget, pending-map, log policy. A new billing image and a new app build are needed; deployment by agreement

- [tech] Billing and dht-peers image builds: npm ci in the Dockerfiles runs with NODE_OPTIONS=--tls-max-v1.2 and retries (fetch-retries=5, fetch-retry-maxtimeout=120000) - the NUC egress stalls TLS 1.3 to the npm registry (read ETIMEDOUT mid-build; verified: npm ping silent by default, PONG with TLS 1.2). The workaround is scoped to the dependency step; runtime TLS is unchanged
- [tech] Seed monitoring: the bitmagnet source is wired into /v1/seed-check and into the client estimate path. Tracker-less hashes (Torznab magnets without tr=, about 39% of rows) and scrape misses get counts from the local bitmagnet as an estimate after DHT: source=bitmagnet, estimate, ageMs; live/verified are never set and tracker-verified rows are never overwritten. The client consumes the estimate seeders/leechers and shows them as "~N seeds · M leechers · via DHT" (existing i18n keys), keeps source/ageMs on the row; an estimate ranks below a checked release and above an unchecked one. The source comes from the admin bitmagnetUrl setting and the bitmagnet switch (same as the Torznab search); answers are cached for 60 s, concurrent requests from different devices share one GraphQL batch; the source wait is bounded by what is left of the 8 s request budget (the app timeout) - a slow bitmagnet neither delays the answer nor drops tracker results. Errors, timeouts or stale data keep the previous answer. Estimates live in the answer only: they are not written to seed_probes, the background refresh and its selection are unchanged, no migration. The seed-check log gains a bitmagnet counter (counts only). A new billing image and a new app build are needed; deployment and DHT_BOOTSTRAP_NODES for the sidecar are by agreement
- [tech] bitmagnet on the NUC stays permanently with the DHT crawler: the compose in ops/vps/bitmagnet mirrors the server (--keys=dht_crawler, ports 3334 tcp+udp, TMDB_API_KEY), README and test updated for the new policy. Web 3333 still binds only to BITMAGNET_BIND, never through Caddy; the Postgres volume is ~8 GB per 1 million torrents
- [tech] Bot: full English for replies, buttons, reminders and donations. The template catalog and UI strings carry ru/en, the language comes from the Telegram account; an unsupported language stays Russian. The constructor shows the base text and samples in the variant language. CIS language infrastructure follows in later PRs
- [tech] Seed monitoring, phase 1: the check reads the snatched count (completed, BEP 48/15) and a checked release shows "downloaded N". Popular hashes refresh in the background once a minute through the same tracker gate; only standard credential-free announce addresses are cached (a passkey or token in the path drops the URL, a mixed list stores nothing), never logged; a failed background scrape keeps the working measurement and backs off for 10 minutes, so the queue is not blocked and the next tick takes another hash. The seed check now covers the visible "New" feed rows on the phone, not only the search top. Migration 015 is additive. A new billing image is needed
- [tech] Seed monitoring: bitmagnet source module - batch seed/leech lookup by infohash over GraphQL (up to 30 hashes per request), freshness policy and merge with current counts, errors never throw into the caller. Complements the Torznab search without duplicating it. Wiring into server.mjs ships in a separate PR after phase 1
- [tech] Seed monitoring, phase 2: scrape and DHT transport. HTTP scrape uses an explicit plain agent to bypass NODE_USE_ENV_PROXY/HTTP_PROXY (the WARP egress blocked trackers) and follows 301/302/307/308 redirects only to https, up to 3 hops, re-running the SSRF gate and the tracker gate on every hop (the per-host gap is waited out inside the deadline, the shared request-window is spent per hop); the per-job timeout rises from 1200 to 4500 ms. The DHT budget rises from 1500 to 6000 ms to match sidecar latency; DHT covers every tracker-less hash in the batch (not just one), in parallel with a cap of 4 inside one shared budget. The dht-peers sidecar receives DHT_BOOTSTRAP_NODES through compose with an empty default and adds those bootstrap nodes on top of the public routers (the LAN bitmagnet port on the NUC), and a ready node with an empty routing table returns not_ready instead of a false zero. A new billing image and a new sidecar image are needed, deployed by agreement; the bitmagnet wiring follows in a separate PR

- [phone] Invite: a balance credit shows the amount
- [tech] Referral variants: balance percent, tiers, friend discount and retention. Off by default. Cancelling a journal row takes back days and balance. Migration 014
- [tech] Referrals: a renewal mostly covered by account credit earns no bonus; a reused friend discount is refused before Stars are charged, and a rejected Stars payment is refunded automatically
- [tech] Admin: Bot replies. Text, buttons, a photo or video, variants by subscription and language, and history. Until a template is saved, the bot keeps the previous text. Billing was not deployed
- [tech] Donation rates are fetched: USDT, TON and BTC from Crypto Pay (CoinGecko fallback), a star as 0.013 USD times the CBR dollar. The admin can leave auto on, type a manual rate, set a markup and a max age. A zero or too-old rate hides that method. Billing was not deployed
- [tech] The local editor became a visual logic editor: a node canvas with triggers, conditions, actions and variables, output-input links, multi-select with a clipboard, five flow templates and a step-by-step debugger with mocks and trace comparison. Node editing is available on the desktop target and the settings page only
- [tech] Logic flows pass validation (cycles, unreachable nodes, value types) and export together with the layout: the scoped diff shows changed rules, nodes, edges and variables. Production apps apply logic only after an explicit export through the generated module design/generated/flow.ts; autosave and preview do not change production
- [tech] Cache nodes: POST /admin/cache/* requires the full role like other admin mutations - a read-only session can no longer change settings, nodes or node tokens
- [tech] App Links: assetlinks.json no longer lists the public debug fingerprint for the release package - a fake APK cannot pass autoVerify and intercept /pair and /t/ links. Debug builds use the .test package
- [tech] Admin login: status polling and the CLI link no longer open a database write on every request - only a confirmed token writes. The three public login endpoints get a per-IP limit, and the disabled password login no longer audits every attempt. An unauthenticated flood can no longer stall payments and activations
- [tech] Donate: the wait window for Crypto Pay and CBR rates after CoinGecko is raised from 250 to 800 ms - the primary source more often prices the quote, with less CoinGecko fallback until the next refresh
- [tech] Admin: NUC logs, a source check, the DHT probe, a crash report and monitor details open in a window over the page. A log has a filter, refresh and copy

- [phone] The embedded 2160 Player is updated to 0.2.26. The seek bar is full width with equal side gutters, elapsed time on the left and remaining on the right (both show --:-- until duration is known), and buffering shows a spinner in the centre button
- [atv] On Android TV the embedded 2160 Player is updated to 0.2.26. The TV screen still uses OMP's own controls
- [tech] The android/vendor/2160player submodule is updated to v0.2.26 (54ad1a1), player-core coordinate 0.2.26. OMP's host does not call safeDrawingPadding, so the inset is not applied twice

- [phone] Watch from: a server row stays dark, with the name and address on one line, the status under them, and the menu on the right. The light box is gone
- [phone] Settings: a section caption sits above its card, with the same inset as the rows. Search uses that inset. Advanced toggles share one card, and the screen does not scroll into empty space
- [phone] Account: Subscription, Payments, Promo code and Telegram. A zero total is not shown as "= 0". A payment is a date, "Renewal · card" and "10.31 RUB". Renew is full width
- [phone] Crash report: a tall "What happened?" field, a counter, and Send stays off while empty. The sheet sits above the keyboard
- [phone] Help: the quick actions are one card of equal rows with a chevron
- [phone] Phone server: "i" by the name opens the note. Clear does not break mid-word. The network line is the card footer, and the VPN warning is its own notice
- [tech] The local theme editor became a visual layout editor: flow and absolute placement with dragging, snapping guides, resize handles, and multi-select with alignment and distribution
- [tech] The editor gained a layers panel with filtering, renaming, hiding, locking, duplicating and pasting clones, plus a style library with presets, style copy and token usage search
- [tech] The editor compares the current theme with the original via the Before/After button and shows platforms side by side; the Accessibility panel checks contrast, font size and geometry, and geometry warnings must be confirmed before export
- [tech] Editor export became scoped: everything, one page or one component by node id, with a diff preview and a list of affected platforms. Production applies the reviewed layout through the generated module design/generated/layout.ts only on explicit export
- [phone] Catalog list: a row swipe reveals the actions under that row, clipped to it. The same gesture no longer switches tabs. A manual update check on a beta, with betas off, says so
- [phone] Catalog: the header and chips stay pinned and do not jump while scrolling. On a poster the badge sits above the season line
- [phone] Account: a Supporter mark on a linked account that donated, and a thanks list. The list shows only people who opened their name
- [tech] Bot and admin donations: a separate payment, migration 012, flag and methods off. It does not change a subscription or referral bonuses. A donation Crypto Pay invoice uses the active mode token and host. Billing was not deployed

- [phone] Help lists common problems first, device chips on one row, and "For your TV". Buttons open Developer Mode, wake-on-LAN, updates, the player and a promo code. An answer can be marked useful or not
- [phone] Settings search hides other rows. The subscription row has a green dot, and the TV is one line "name · webOS". Deleting a TV asks first. Watch-from hides the network block unless "by network" is on. The phone server address can be copied and shown as a QR. Advanced shows a 1 GB cache bar
- [phone] A "best only" subscription still shows the best release on the card when it is below the threshold and no notice is sent
- [phone] A subscription has its own Telegram switch. The phone remembers it. A check does not send finds to the bot
- [phone] Account shows the card price, fee and total, cancel auto-renew, and recent payments. An old server does not send these fields
- [phone] Remote: a larger pad repeats while held, color keys are compact, hardware volume keys work, and touchpad speed is a slider
- [phone] Help buttons open renew, the phone TorrServer and diagnostics. The opened screen asks "Did it work?"
- [phone] Settings shows days left on the subscription row and a green dot on the connected TV
- [phone] When the TV does not answer, the remote shows one plate with Turn on, Retry and a wake hint. Controls dim, the link has a green dot, and button or touchpad mode is remembered
- [phone] Account status is large, with a green dot and days left, and an info button. Telegram is one line, without the id or the bot line
- [phone] Now on TV: the empty gap above chapters is gone. A next-episode card and Skip the intro when an intro exists. Tap Chapter N of M for the list. A long press skips, repeats, or always skips Recap and Credits
- [phone] A subscription page has edit, pause and delete in the header, a poster, quality chips, notifications, a link to the card and a check count
- [phone] The subscription sheet keeps Delete and Save above the system bar. A swipe down with unsaved edits asks whether to save them. Releases already found do not notify
- [phone] An episode is no longer marked watched because the file was only preloaded or probed. The mark needs a real watch or a manual mark
- [tech] Billing: a separate Crypto Pay testnet token (`CRYPTO_PAY_TESTNET_TOKEN`). The testnet switch picks the token and the host together. Invoice creation and the `/v1/crypto-pay` signature use only the active mode. With testnet on and no testnet token, crypto stays disabled and the live token is not sent there. A webhook signed by the other mode returns 200, is logged as ignored, and does not extend a subscription. The billing image was not deployed
- [phone] Catalog: one, two or three cards a row, list and compact. The poster keeps quality on the left and the season line at the bottom, plus watching and a progress bar. The list has a status line and no size
- [phone] Search: plus opens magnet paste and a .torrent file, and a pasted magnet on any tab opens add. An http(s) .torrent link from another app is added the same way. A file error is visible at once. The feed line drops the tracker phrase, and 0-1 seeds are marked. The sources hint is one line with a close button
- [phone] Calendar lists days, Earlier stays folded, and the aired/today plates are gone. Month view marks today with a yellow circle, the selected day in gray, up to three dots plus a count, and a yellow dot for a subscription. A subscription that is any quality and best-only reads "best"
- [phone] Remote: the settings button is a gear, not a sun. HDMI inputs stay hidden until the TV is connected
- [phone] Account: Renew opens card, stars and crypto. There is no separate Crypto button. The promo field and Activate sit on one row, and an empty button stays dark
- [phone] Settings: each video player option has a subtitle, Built-in is marked recommended, and the yellow outline is gone. The TV list hides the IP and the active TV has a thin yellow frame. Watch-from shows only the selected rule. The bug report opens as a sheet. Stop server is a link
- [phone] Help: an empty search offers Ask in Telegram. Buttons open the TV install and the TV list. The selected device chip has no yellow outline
- [phone] Search remembers recent queries and offers a magnet that is already on the clipboard
- [phone] A subscription edit has a seed stepper. Check now is the yellow button. A future calendar episode says Remind me, and "forever" reads as the season finale
- [phone] Tell friends shows the link, code, QR and Share while the program is on. The link opens a page with the code. While the program is off, the screen says so
- [tech] Referral admin: six switches, bonus days at most 14, a 7 day delay, a yearly cap of 12 months, a journal and manual cancel. App and bot notice text. Billing was not deployed

- [phone] Catalog header hides with 24px hysteresis and the chips stay. Continue layout sits on the title row. History link is gone. List swipe uses dark, red and green actions and only one open row
- [phone] The phone stays in portrait, including after the player. TV orientation is unchanged
- [tech] Referral accrual rules and migration 011, off by default. Billing was not deployed

- [phone] Catalog chips show that the row scrolls: the right edge fades, the next chip is cut, and the row nudges once on the first open
- [phone] Continue watching collapses with a chevron. The row can be large cards, mini tiles, or one line. The choice is remembered
- [phone] In the poster list the quality mark is a ribbon on the right edge of the poster. Swipe left removes the item or marks it watched. Grid items that are already in Continue are marked "watching"
- [phone] When a TV is paired, the series button and an episode tap play on the TV. "on the phone" stays a separate link. With no TV, playback stays on the phone. Skip and monitoring sit at the bottom of the series page
- [tech] On a pull request, desktop CI installs apt packages, Python and cargo test only when desktop/src-tauri, Cargo files, this workflow or the Rust test inputs change. Push, tags and manual runs still always run them. Apt packages are cached and installed with --no-install-recommends, the man-db trigger is disabled, mirror retries are capped, and the apt step times out after 10 minutes. The CI apt install (shellcheck, rsync) does the same

- [phone] Catalog header: Mine is filled, icon buttons are 40 by 40. Scrolling hides the Mine / Discover row and keeps the chips on a solid dark bar. Continue shows the device and time, only items at 2-90%, a finished episode moves to the next one, and anything untouched for 30 days leaves the row. Long press: remove, mark watched, start over. Settings: Shared history across devices
- [phone] A series opens at the top. The main button is two lines, and the release line has one Change action. Season chips stay when there is one season, and voice-over is stored per season. The episode list is shorter: number on the left, a check for watched, missing episodes stay visible, and a watched counter
- [phone] List and compact rows keep the title on the first line, then "1 season, 6 episodes" or "Movie, year". New season is a filled badge, new episode is an outline. Sort: new episodes first
- [tech] omp-player.online and the download page serve stable Windows (installer and portable), macOS (Apple Silicon and Intel) and Linux (AppImage and deb) builds. Desktop beta labels are gone. The buttons read update-windows.json, update-macos.json and update-linux.json, which the desktop workflow already publishes. A beta in the same feed does not replace the stable buttons, so the next stable build does not need new links. Primary buttons in one row sit on the same line

## 0.30.0

- [phone] The remote can turn a TV or a box on. OMP remembers the MAC and broadcast address of a paired device, and a device can be added by MAC. Turn on sends Wake-on-LAN. LG, Samsung and Android TV get power, volume and input commands. A phone with an IR blaster offers brands and a code test, and a button can be learned with an ESP receiver or pasted as Flipper, Pronto or raw
- [atv] When the remote wakes the box or starts playback on it, OMP turns the TV on over HDMI-CEC and switches the input. Settings include Turn the TV on over HDMI-CEC. If the system rejects the command, OMP keeps going
- The OMP account has a Crypto button that opens a USDT, TON, or BTC invoice when an admin has turned that method on. Telegram Stars are paid in the bot, with no fee added on top
- Desktop: macOS (Intel and Apple Silicon) and Linux (AppImage and deb) join Windows. Auto-update uses the same feed: NSIS, DMG or AppImage. macOS is not signed by Apple: right-click and Open, or System Settings - Privacy and Security - Open Anyway
- On a computer the menu is on the left: labels, an icon rail, or hidden. A button and Ctrl+B (Cmd+B on Mac). The choice is remembered. On a narrow window the menu covers the content. Sheets and confirmations open above the menu
- On a computer posters highlight, and a right click opens the same menu as a long press. Space pauses, arrows seek and change volume, F is fullscreen, Ctrl+K or Cmd+K opens search, Esc goes back. Rows scroll with the wheel
- A wide screen shows more catalog columns. The mini player can float with the PiP button. A .torrent file or a magnet can be dropped on the window. Several files: the first one opens, and the queue does not drop it. The tray can show, hide and quit
- The download page and omp-player.online list macOS and Linux. A tile stays hidden when the feed has no file
- On launch OMP compares the installed 2160 Player and TorrServer with the latest release. When a newer one exists it asks: Update or Later. Later is remembered for that version. If the installed version cannot be read, nothing is asked
- [phone] The embedded 2160 Player is updated to 0.2.25. On Realtek devices with Android 9, AC3 audio stays in sync when a file opens and when the audio track changes
- [atv] On Android TV the embedded 2160 Player is updated to 0.2.25. On Realtek devices with Android 9, AC3 audio stays in sync when a file opens and when the audio track changes
- Search puts first the release viewers finish without stalls. A short label explains the pick, and a popular voice-over is suggested until you choose your own. Settings include "Help improve picks", on by default, and you can turn it off
- While a release card or the chosen search row is open, OMP asks TorrServer to fetch the start of the file. An MKV also requests the index at the end. Leaving the screen stops the request. On mobile data this stays off until the setting allows it
- Search marks the best release: tracker seeds or a DHT estimate, quality, a codec that fits the TV or the phone, and size against the measured link speed. A short badge says why. Any other row can still be chosen
- If speed and buffer are still not playable after 18 seconds, OMP offers another release of the same title from the same position. The TV's built-in player can open one already in the library. 2160 Player does not switch by itself
- Billing progress keeps the year, so two films with the same name do not resume each other. Phone and TV use the same episode key. A finished file does not resume at the end on another device
- Before playback, when TorrServer can read the file, audio and subtitle tracks are listed. The choice is remembered for the series or title and applied on the next episodes
- A signed-in account stores the episode position in billing. Another device offers "Continue from mm:ss"
- When playback cannot start, the screen says why: few seeds, the codec, a slow network, or TorrServer is not responding. Buttons: another release, lower quality, retry
- [tech] Billing: Telegram Stars (sendInvoice, XTR, no provider token) and Crypto Pay (USDT, TON, BTC). Both stay off until an admin turns them on. Extension matches YooMoney: one order extends once, a repeated webhook does not extend again. A short payment does not turn a subscription on. The Crypto Pay signature is checked against the raw body with CRYPTO_PAY_TOKEN. Star refunds use refundStarPayment on the user card. Migration 010_pay_methods. The billing image was not deployed
- [tech] webOS beta: the browser GET /v1/rollout answers CORS and allows the X-Device-Id header. A crash with no account is stored, and changing the device id does not bypass the IP limit. Until the server says this device is inside the beta percent, the app stays on the stable feed
- [tech] Billing admin: promo codes with an expiry and a percent discount, broadcasts only after an explicit confirm, a beta percentage, backup archive check, crash groups and an admin login journal. The app sends crash reports and asks whether the device is in the beta percentage. Panel login is confirmed by a Telegram button that shows the IP and device. The one-time shell link still works. Nothing was deployed to the NUC
- [tech] Billing admin: sidebar, service and payment overview, tables, sources, ranking from watch data, settings rollback, NUC, funnel and revenue. Live updates use SSE /admin/api/events, otherwise a poll every 12 seconds. Apps send POST /v1/presence (install, sign-in, payment). Read-only role is a Telegram id list in settings. Container restart is allowlisted and needs a separate proxy. Nothing was deployed to the NUC
- [tech] The android/vendor/2160player submodule is updated to v0.2.25 (cae50cf), player-core coordinate 0.2.25. The player2160-update workflow opens a PR for a new release. The TorrServer update workflow still opens a PR and skips a release that fails the sha256, size or version checks
- [tech] Installing 2160 Player from the update dialog waits for package tv.p2160.player, deletes the downloaded APK and unregisters the receiver. OMP itself is not relaunched
- [tech] The omp-player.online site and the download page share one dark grid: header, hero, features, platforms, subscription, questions and footer
- [tech] The download page has one tile each for Android, Android TV, LG webOS, Windows, macOS and Linux. Version, size and sha256 come from the feed, the date from GitHub Releases via releaseUrl
- [tech] Desktop CI builds an NSIS installer and a portable exe, two DMGs (Intel and Apple Silicon, ad-hoc) and a Linux AppImage with a deb. Feeds update-windows.json, update-macos.json and update-linux.json include sha256 and size
- [tech] Billing learns from playback: POST /v1/watch-signals, GET /v1/watch-best, migration 009_watch_quality. One vote per account and device. Shared tables keep hashes and counters only. The score blends seeds and DHT with real signals. watchRankEnabled is on: with no signals the search order does not change. The Picks admin tab shows scores and can pin or ban a release. Every 15 minutes the best release of an active series is stored, and when cache nodes are on it is sent once a day into cache_interest (noteInterest). The billing image was not deployed
- [tech] Billing: GET and POST /v1/progress, table playback_progress, migration 008_playback_progress. 007 is taken by cache nodes. A new billing image is required. Nothing was deployed to the NUC
- [tech] Foundation for popular-release cache nodes: migration 007 (nodes, assignments, interest), registration and heartbeat with a per-node token (only the hash is stored), assignment pull and a popularity pass. The flag stays off until an admin turns it on. The Cache admin tab covers nodes, a one-time token, disk, heartbeat and pinning. A separate server is documented in ops/cache-node and is not part of deploy.sh. The app switches source only when billing returns a node and the flag is on. The billing image was not deployed

## 0.20.12-beta.5

- A search row with no tracker address says "No tracker address". When DHT returns an estimate, the same line adds "~N seeds via DHT". That is an estimate, not a tracker check. A count of DHT addresses is not a seed count. Phone, TV and the Windows app use the same line
- [tech] Added a local preview editor for themes and interaction rules with independent Windows, macOS and Linux styling, simulation, drafts and protected export
- [tech] Added a Figma-inspired editor workspace with a layers panel, canvas zoom and panning, a compact inspector and keyboard shortcuts
- [tech] All desktop pages, including Connect, and shared or legacy templates are editable through theme tokens applied in the real preview
- [tech] The editor renders real Android phone, Android TV and LG webOS screens with independent themes, isolated fixtures and CSS export for all six platforms
- [tech] Buttons, inputs, cards and choice rows on phone and TV are marked as editable templates with real overrides and export checks
- [tech] Default, hover, focus, active, disabled and error states are applied to real previews and state overrides on every platform
- [tech] Snapshot history supports names, comparison with the current theme, restore, delete and undo
- [tech] The theme editor shows an autosave error and offers a retry. The error text is not stored in the saved draft and does not return on undo. A background save does not leave an unhandled rejection
- [tech] omp-dht-peers sends get_peers with scrape=1 (BEP 33), merges the BFsd and BFpe filters, and estimates seeds and peers. POST /v1/seed-check uses that for a release with no tracker (one lookup per batch, seed_probes cache, migration 006_seed_probe_dht). A new billing image and an omp-dht-peers rebuild are required. Nothing was deployed to the NUC
- [tech] bitmagnet is an extra Torznab source next to Jackett and JacRed. It stays off until the settings have a URL and the switch is on. Its seed and leech counts go through the same check, and the same infohash is merged. The test compose in ops/vps/bitmagnet is not part of deploy.sh

## 0.20.12-beta.4

- Search shows checked seeds or "not checked" on its own and reorders the list. A row no longer jumps between "0 seeds", "No tracker address" and DHT peers: that is one result, the same for the automatic check and the Seeds button
- [tech] The release workflow installs desktop dependencies before npm test, so the build can resolve @tauri-apps/api

## 0.20.12-beta.3

- [phone] Checked search seeds stay when you leave the screen and come back
- A release with no infohash is marked "not checked"
- Search puts releases with checked seeds on top. Tracker counts show first, then the checked numbers arrive within a few seconds and the list reorders. The TV cursor stays on the same row. Unchecked releases stay lower and are marked "not checked". The same infohash from different sources is merged
- [tech] Billing: POST /v1/seed-check checks seeds for the top 30 releases (HTTP and UDP scrape, one DHT lookup when the sidecar is on). Measurements are stored in Postgres (005_seed_probes): popular 20 minutes, rare 4 hours, an empty answer 10 minutes. A shared concurrency cap and a per-host pause keep the home IP from getting banned. A new billing image is required. There is no background cache refresh

## 0.20.12-beta.2

- The first OMP desktop release for Windows: catalog, search, embedded or external TorrServer, external mpv and updates through an NSIS installer
- The OMP download page offers the Windows beta: a direct NSIS installer link and the version from the update feed
- Desktop: the embedded TorrServer stops on exit and no longer starts automatically when an external server is selected

## 0.20.12-beta.1

- [phone] The app opens again after an update. If Android blocks the activity start, an update notification offers to open it
- [atv] The Android TV app opens again after an update or offers to open itself with a notification

## 0.20.11

- [phone] In landscape, Discover puts the catalog title and the view, sort and search buttons on the same row as Mine / Discover. Filters stay below. The TV button stays. Portrait is unchanged
- [phone] The embedded 2160 Player is updated to 0.2.24. AVI files with WMV and VC-1 are supported. A network stall now reports no connection to the source instead of a damaged file
- [atv] On Android TV the embedded 2160 Player is updated to 0.2.24, adding WMV and VC-1 playback in AVI and a network error instead of a damaged-file message
- [phone] New tabs and the calendar filter no longer spill past a 320 px screen. Horizontal chip scrolling in search is preserved
- [tech] The mobile overflow check recognizes horizontal `.m-chips` without false failures and runs through `npm run check:overflow` in CI
- [tech] The release workflow runs the full billing suite on Postgres 17. Text checkouts use LF, and the full local test suite is documented for Linux and WSL
- [tech] Billing no longer sends the indexer's Basic auth to an external HTTPS redirect when downloading a torrent. Insecure HTTP and userinfo in a redirect are refused. External loopback, private and link-local targets are blocked both for literal IPs and after DNS lookup. The connection is pinned to the checked IP while the original hostname is used for TLS, and mapped IPv6 is refused. The response is capped at 5 MiB, and both requests plus the body read share a 20 second timeout
- [tech] Linking a device to Telegram now requires explicit confirmation with its identifier and a Link button. Cancel and repeated clicks do not grant access. `/v1/link/start` and `/v1/link/claim` are rate limited
- [tech] SSH deploy requires `VPS_KNOWN_HOSTS` and uses `StrictHostKeyChecking=yes`. The GitHub token is written only after the server is verified and is never copied when that check fails
- [tech] Admin responses send `Cache-Control: no-store` and a strict CSP. HTTPS sessions use the `__Host-omp_admin` cookie with HttpOnly, Secure and SameSite=Lax, while documented HTTP LAN access keeps the compatible `omp_admin` cookie. JSON bodies are capped at 256 KiB, indexer responses at 2 MiB, and active rate-limit keys are bounded

## 0.20.10

- The chosen episode starts a queue from that episode through the end of the same season, and the next one starts at once, with no countdown. The next season does not start on its own. If this release has no such episode, that is said and it can be searched for. Stop and a repeated end do not move the queue. The system player still opens one episode
- The chosen copy of an episode stays in the queue when the release has another. A file that skips a number, such as S01E01E03, does not jump over the missing episode. The episode count is the season being continued, not the season on screen
- An episode with no season number, such as E01, still queues until a gap. A file from another season's folder does not fill that gap. A season written in the file name wins over the folder
- A fractional episode, such as E02.5 or S01E02.5, is not episode 2 and does not fill the gap. A normal E02.mkv, including a quality tag such as E02.1080p, is still episode 2
- A film with extras returns to the card when it ends, instead of opening the next file. A TV launch from a card that is not in the list yet sends the same season queue
- When the file names leave out the season and the card knows the season and its episode count, the TV is told about the missing episode too. Another season's count still does not cut the queue
- [phone] Where to watch shows the server, the network and the rule. The phone's current Wi-Fi can be used: Android asks for permission only from that button. If the name is unavailable, it is typed. The TV server stays, and playback is not switched
- [phone] Finding a server in Where to watch runs without a network name, and when one server is locked. A choice or removal of the current server during playback is applied after it stops. Settings of a password-protected server open with the saved login
- [phone] A confirmed server removal stays if another server is chosen or a network name is saved during playback. Switching to by network does not turn always-one-server back on
- [tech] Billing accepts a YooMoney wallet notice signed with sign (HMAC-SHA256). An empty test notice and test_notification answer 200 and do not turn a subscription on. The amount is checked against the order, currency 643 and the documented fee. A browser return does not turn a subscription on. The secret is still BILLING_YOOMONEY_SECRET
- [tech] The YooMoney payment link opens the button form, with wallet (PC) and card (AC) chosen separately. The amount due is the subscription price plus the YooMoney fee from the form docs: wallet 1% borne by the recipient from the amount due, card 3% borne by the recipient from the charged sum. A 10% markup is not used. The targets field is not in the link
- [tech] Admin confirmation of a held payment checks the same amount as the notice. An old hold without a charged sum keeps the previous check

## 0.20.9

- [phone] Remote chapters show the name from the file metadata. A title that is only a timestamp becomes "Chapter N", and the row keeps a single time. The list sits under the controls instead of a blank screen
- [phone] The Discover title and search sit on one row, with less empty space. In landscape the list scrolls clear of the mini-player and the bottom bar. The four views and the width-based grid stay
- [phone] An episode in the list, the remote, the mini-player and the calendar reads "episode 1 · Title". The season is added when the release or the show has more than one. Order and playback stay the same
- [phone] In New, Feed, a tap opens an action menu: details, the site, add, watch. The + and play buttons do not open that menu
- [phone] An NNM-Club feed row has no magnet, so it has no tracker address: that address is on the topic page. A seed check opens that page. Until the page is read, the site's own seed count stays. If the page fails or has no address, the reason stays on screen. No address is invented
- [phone] A long subscription title no longer shares a row with Edit. The calendar keeps List / Month and All / My subscriptions on one strip, rows no longer touch, and Find lines up
- [phone] The phone can pick a TorrServer for a Wi-Fi network: the saved server is checked first, otherwise one search, otherwise the primary server. The first find asks before it is remembered. Several servers show a chooser. Playback does not switch servers. A password is never sent to another address. When Android cannot report the network name, it is typed. TV settings and the TV link are left alone

## 0.20.9-beta.6

- [phone] Discover's plain list, including the homepage and a filmography, still loads the tile card. A title in another script falls back to English, and a coming-to-digital film keeps its year. One line leaving the screen does not cancel that load while the card is still visible. After a network failure the card is asked again once the pause has passed and a line comes back on screen, even if another part of the card never left
- [phone] Library and Discover now have the same four views in portrait and landscape: Large cards, Medium cards, List with pictures, and List. Columns follow the screen width, a card stays at a readable minimum, and a short row fills the width instead of collapsing to the left. The selected view is marked and remembered. Old Discover choices of 2 columns become large cards, and 3 or 4 become medium cards. Rotation reflows the grid without loading the list again. A saved list shown when the catalog is unavailable uses the same view. The Discover homepage uses the same four views: poster rails for the card modes, rows with or without pictures for the lists

## 0.20.9-beta.5

- [phone] In landscape, card zoom in Library and Discover now applies instantly, without overlapping cards or scroll jumps. Cards and their captions are sized to the available screen height
- [phone] Downloaded APK files are now deleted automatically after a confirmed installation. If installation is cancelled, the file is kept for a retry
- [phone] The remote's episode list shows the episode number and its TMDB title. The filename remains when the title is unavailable

## 0.20.9-beta.4

- The built-in TorrServer is updated to MatriX.150
- [tech] On the download page, stable and beta version badges stay to the right of their headings at any viewport width

## 0.20.9-beta.3

- [tech] The OMP download page is available in Russian and English on GitHub Pages. Direct links to stable and beta APK/IPK packages and the OMP logo are added. watchOnPhone tests are isolated from the network

## 0.20.9-beta.2

- [phone] A Retry button now appears when a secondary screen fails to load
- [tech] HTTP request and response sizes and APK downloads are limited. Timeouts abort network requests. The audio player does not forward Authorization to another origin on redirect. The billing image is pinned by digest and PostgreSQL client version

## 0.20.9-beta.1

- [phone] Secondary screens now load on demand. The initial JavaScript bundle is about 2.6 times smaller
- [tech] Dependencies are updated and known npm vulnerabilities are resolved. Billing installs are pinned by package-lock.json and use npm ci
- [tech] External Docker images are pinned by digest. Health checks and service-readiness waits are added
- [tech] Android tests no longer depend on reverse DNS and cannot hang on a local HTTP-server failure

## 0.20.8

- The built-in TorrServer is updated to MatriX.149
- [phone] New, Calendar has List and Month. List puts aired episodes on top, then weeks. Month is a grid with day marks and that day's episodes under it. Several episodes on one day can each be chosen in the sheet
- Check seeds asks the tracker and, when signed in to OMP, the server how many peers DHT can see. A line such as "≈12 peers online · via DHT". With no tracker address and a sign-in, only DHT remains. With no sign-in, and on webOS, the old tracker line stays
- [phone] When Telegram is already linked and the account has a subscription, the phone signs in on its own, with no code. Sign-in turns on paid search and DHT and turns ads off at once. Disconnect and Unlink turn all of that off at once, including on a TV
- [phone] Search keeps a release only when its title shares the query's significant words. A season number does not get in the way. When nothing matches, the list is empty and weak matches sit in Similar results
- [phone] Search sources has a row "OMP server · Jackett, JacRed". In results the paid sources are named OMP Jackett and OMP JacRed
- [phone] New, Subscriptions: the card and Delete share one style. A right swipe checks that subscription, a left swipe deletes with confirmation. Text fields have Clear, and the label-size slider starts at 4 px
- [phone] On a multi-season release page, the Episodes list shows only the chosen season
- [phone] The built-in player is updated to 2160 Player 0.2.19: a broken stream is retried, then Stream interrupted
- [lg] Separate audio files from the release play in the webOS player next to the built-in tracks
- [phone] A catalog card can be shared: the icon next to Back on a film, series or season
- Mine and Overview can show OMP ads marked Ad. OMP is free; a subscription removes ads
- [tech] DHT on button press: omp-dht-peers service (compose profile dht), billing GET /v1/dht-peers, counters in Postgres (004_dht_stats), admin DHT tab, per-minute limit from settings
- [tech] POST /v1/link/claim issues tokens to a device the bot already linked. Sign-out cancels a claim not yet saved. POST /v1/link/clear drops the link
- [tech] deploy.sh syncs docker-compose.yml, dht-peers and Caddyfile.nuc, and recreates only billing and dht-peers when their files change

## 0.20.8-beta.7

- [phone] When Telegram is already linked and the account has a subscription, including the grace period, the phone gets a sign-in on its own. No code is needed. When every device slot is taken, the existing "all devices are taken" text is shown. With no subscription, the code field stays
- [phone] Search sources, under Indexers, has a row "OMP server · Jackett, JacRed": connected until a date, no subscription, or not responding. A tap opens the OMP account. In results, in the "no answer" line and in the source list, the paid sources are named OMP Jackett and OMP JacRed, so they do not clash with your own Jackett
- Signing in with a code or with linked Telegram turns on paid search, the DHT check, and turns off ads and the monitoring cap at once. Disconnect and Unlink turn all of that off at once, including on a TV that follows the phone's subscription. Unlink also frees that device slot on the server. An answer that arrives after sign-out does not sign the phone back in and does not clear a code entered after that. A code entered while the automatic sign-in is still waiting also stays, and its token stays in the Keystore. No app restart is needed
- [tech] POST /v1/link/claim issues a token pair to a device the bot already stored in linkedDevices. A telegramId in the request is not read. The same slots and binding as POST /v1/activate with tokens pair. Sign-out and entering a code cancel a claim that has not been saved yet. A claim that already saved does not clear a session a later code replaced. Refresh-token Keystore writes run one at a time: if a cancelled claim's set() was already in flight, the current session's token is written again after it. POST /v1/link/clear drops linkedDevices and unbinds the device code (the registry revokes the row). Limit: BILLING_CLAIM_IP_MAX (30) and BILLING_CLAIM_DEVICE_MAX (10) per BILLING_CLAIM_WINDOW_SEC (600). 0 turns the limit off. Over the limit: 429 and Retry-After. Defaults live in the code and in docker-compose, so .env does not need a change. No migration. A new billing image is required
- [phone] In the release sheet, Check seeds sits in the same row as Add, On the phone and On the TV. The label in that row is the short one, Seeds
- With no OMP sign-in, a seed check whose tracker did not answer adds one line: DHT check needs an OMP subscription. No DHT request is made: without a billing session there was none. webOS shows no hint
- [phone] Search does not stay on All sources · 0 while sources are switched on in Search sources. A chip whose ids no longer exist (a source registered again, or a paid source removed) does not zero the search: the switched-on sources are used. That fallback is the search screen only. A monitoring subscription keeps its own source list: a missing id does not widen the check to every switched-on source. While the search screen is open, a source that appears updates the count and repeats an empty search
- [tech] Billing writes one log line for every GET /v1/dht-peers (status, ms, device as the first 8 sha256 hex chars). No token and no infohash, including a 200 response and a 500 when the store read or the token check throws. A new billing image is required. Caddy and the sidecar stay as they are. No migration
- [tech] Admin DHT tab: whether the sidecar answers, rss when /health reports it, /v1/dht-peers calls in 24 hours, the share that returned peers, average time, and the last 10 errors (time, status, short reason). Counters stay in process memory as one-minute buckets over 24 hours, so a busy day is not cut off, and are empty after a restart. No token, full device id, or infohash. Sidecar GET /health adds rss and does not open the DHT socket. A new billing image and an omp-dht-peers rebuild are required. No migration

## 0.20.8-beta.6

- [phone] In search, Check seeds stays to the left of add, inside the text column, at the same height as the round buttons. On a narrow screen the label is Seeds even without container queries, and the button shrinks when space is short, so it does not cover the poster. The same applies when the check is DHT only
- Check seeds, when this device is signed in to OMP, also asks the server how many peers DHT can see right now. That is not a seed or leecher split: an estimate, a line such as "≈12 peers online · via DHT", beside the tracker answer. If the tracker does not answer, only that estimate remains. With no OMP sign-in, and on webOS, the tracker line stays as it is
- [phone] A release with no tracker address still shows Check seeds to the left of add when this device is signed in to OMP. The check calls DHT only, and the line is "≈N peers online · via DHT". With no sign-in the button stays hidden and the No tracker address line stays
- [tech] DHT on button press only: service ops/vps/dht-peers (container omp-dht-peers, compose profile dht, no published ports, mem_limit 150m, no database). The DHT socket opens on the first request and closes after 10 minutes idle. Internal GET /v1/peers with Bearer DHT_PEERS_TOKEN. Billing: GET /v1/dht-peers?infohash= with the device token, no subscription required, 30 requests per device per 10 minutes. The answer is a peer count only, with no addresses. An empty token: 503 disabled, and the app keeps the tracker check. deploy.sh does not start the container. On the NUC it is started separately, after DHT_PEERS_TOKEN is set. No migration
- [tech] The tracker answer is shown as soon as it arrives. The DHT estimate is added when it arrives and does not hold the line until the DHT timeout
- [phone] On New, Calendar, several episodes of one show on the same day can each be chosen in the sheet. Find the new episode searches the chosen episode. Open in the catalog, Search releases and Cancel stay. This works in List and on a day in Month
- [phone] In search, Check seeds sits in the button row to the left of add, at the same height. The date moves into the size line. On a narrow screen the label shortens to Seeds. A release with no tracker address has no button, and the No tracker address line stays. In the release sheet the button sits with Add, On the phone and On the TV, not in the size line

## 0.20.8-beta.5

- [phone] New, Calendar has List and Month, and the choice is kept. List puts episodes that are already out on top (the out badge and Find), then This week, Next week and Later, with the date on the row. Month is a grid with today highlighted, arrows and a swipe to change month, a marker and a count like +3 on days with episodes, and that day's episodes under the grid. List and Month read the same episodes: List keeps the nearest 30 days, and Month shows the open month. A season with no premiere date still stays in List when an episode aired recently. A show that failed is asked again and does not hide the shows that answered. The filter All / My subscriptions only is there because the calendar includes series from Mine and subscriptions. Tapping an episode opens a sheet with the poster, title and code: Open in the catalog goes to that season, Search releases looks up the title and season, and Cancel opens nothing. When the show is in the catalog and followed, Find the new episode searches that episode
- [phone] The seed check in search is a dark chip labeled Check seeds, with a loading state and the answer, instead of an empty gray box. On a result card the chip is on its own line, so a narrow screen still fits the add, phone and TV buttons. The tracker's seed count is replaced after a check
- [tv] The seed check is labeled Check seeds, the same as on the phone
- [phone] An episode that names no season is counted once, in the whole-torrent header or in Extras, and also in the header when that is the torrent's only season. It is not added to every season of a multi-season pack. A season with a single downloaded episode still shows the announced episodes after it. A field's clear button disappears when the value is wiped through its ref, as a password is after a failed sign-in
- [phone] Search keeps a release only when its title shares the query's significant words. Season and episode tokens such as a season number or S11 are ignored, and light stemming covers inflected titles. A series title plus a season number no longer lists unrelated releases. When nothing matches, the list is empty, and weak matches sit in a collapsed Similar results section. While sources are still answering, that section does not reorder cards already on screen
- [tv] TV search drops releases that do not share the query's significant words, by the same rule

## 0.20.8-beta.4

- The built-in TorrServer is updated to MatriX.148
- [phone] On New, Subscriptions, the card and Delete are one card. A swipe right checks that subscription now, with progress and a result. A swipe left deletes it after confirmation. Delete inside the card asks too. A short swipe snaps the card back, and a vertical move still scrolls the list
- [tv] On New, Subscriptions, Delete sits inside the same card, without a separate block
- The Label size slider starts at 4 px on the phone and on the TV, including the native player. The TV steps by 2, the phone by 1. A saved size under 4 is raised to 4. A saved size already in range stays
- Text fields have a clear button inside the field, on the right. It shows only when the field is not empty, clears the text and keeps focus. On a TV the D-pad can reach it
- Next to a tracker seed count, Check asks the tracker for the current seeds and leechers, even when Live seeds is off. A spinner shows while it runs, then the line is the seed count, the leecher count and now, or a message that the tracker did not answer
- [phone] On a release that holds several seasons, Episodes lists only the selected season. Another chip switches the list, episode numbers start again, and the header counts that season. Files with no season stay under Other
- [tv] On a release that holds several seasons, season chips switch the episode list, and episode numbers start again. Files with no season stay under Other
- Paid Jackett and JacRed stay off until the server confirms the subscription. An answer from the last 6 hours is used when the app starts, so a subscriber does not wait on that request. Older than 6 hours, or never confirmed, the sources stay off until the server answers. TV search through the phone answers at once with the free sources and the last confirmed paid state, and refreshes `/v1/me` in the background, so a slow server does not mark the phone offline. Ads and the monitoring cap are checked again when the app comes back, if the last answer is older than 15 minutes, and about every 6 hours. If the network fails, a date the server already sent still counts. If the server sent no end date, no extra days are added after the paid date
- [tv] A linked phone hides ads on the TV for 6 hours after its last subscription answer. If the phone stays silent longer than that, ads come back
- [tech] The next subscription check is 6 hours after the `/v1/me` answer, not 6 hours after the app opened. Otherwise the first tick sees an answer just under 6 hours old, skips it, and the next check is about 12 hours later
- [tech] `GET /v1/me` adds `monitorMax`: 0 while the subscription is on (no monitoring cap) and 10 when it is off. The monitoring list stays on the phone, and the server does not store it. The app uses the number from the last answer. Released 0.20.7 and 0.20.8 ignore the field. No migration
- [tech] `GET /v1/ads-config` stays public: the banners are not a secret, and released apps call it with no device token and still get ads. The limit per IP is `BILLING_ADS_CONFIG_IP_MAX` (120) per `BILLING_ADS_CONFIG_WINDOW_SEC` (600). 0 turns the limit off. Over the limit: 429 and Retry-After. The defaults are in docker-compose, so `.env` does not change. Deploy a new billing image. No migration

## 0.20.8-beta.3

- Test-mode labels sit in the bottom-right corner of the control, so a card edge no longer clips them. A grid code moves when it would cover the card in that same corner. On the TV and in the native player the size slider is 8-36 px, step 2, default 20. 8 px is 6 pt. On the phone it stays 8-24 px, step 1, default 12: that minimum was already 6 pt. On a TV the number is in the 1920x1080 layout, so 1080p and 4K show the same size
- After a paid search is refused (the subscription has ended, or the device is over the limit), ads and the monitoring cap turn on at once, without waiting for the account screen to open again. A source that is switched off does not clear the subscription. A refusal for a request that started on an older code does not clear a subscription entered while it was running. A new /v1/me answer turns paid search back on. A phone linked through Telegram without a code still remembers that sign-in, so Settings offline does not say Sign in
- [phone] Subscriptions in New each show a poster. When the title had none at the moment it was added (a search, a season, a typed query, Want from the TV), OMP looks one up and fills it in, including subscriptions saved earlier. A letter tile shows only when no poster exists. Delete stops monitoring that title, and a refresh does not bring it back
- [tv] Want to watch sends the poster to the phone. With a phone linked, removing a title asks first, because the subscription and its saved findings are deleted too. The subscription that was saved is the one removed, even when a film from Soon digitally had no year then. Subscription rows show the poster
- [tv] On a release card with no poster, Up from the cast row reaches the buttons when they wrap onto two rows and the page is scrolled down
- [tv] On the season page, moving focus onto a season chip does not switch the season. OK switches it
- The player title of a release added by a magnet link with no display name is the name from the files, from the first episode
- In the library that release shows the season under the title, not the file size, and the poster is looked up by the name from the files
- A series remembers a dub and subtitles only after a choice in the player. A track 2160 Player turned on by itself is not saved
- [phone] The built-in player is updated to 2160 Player 0.2.19: a broken stream is retried three times, then "The stream stopped", the file is not marked watched, and the position stays the last good one. A tail under 30 seconds counts as watched only for a file of 10 minutes or more. While buffering, D-pad focus no longer jumps to the centre button
- [atv] A 2160 Player result with no address still saves the position. An explicit not-watched flag does not mark the episode from the position alone
- [lg] Separate dub files in a release (for example Rus Sound/LostFilm/Show.S01E01.mka) show up in the webOS player next to the built-in audio tracks. While one plays, the video stays muted and the file plays as its own audio in step with the picture. If the TV cannot open the file, the video track comes back on
- [tech] The omp.tracks line is written to logcat through native logDiag. loggingBehavior stays none, and the line has no secrets
- [tech] The android/vendor/2160player submodule is updated to v0.2.19 (5fde56f), player-core coordinate 0.2.19. The result contract is unchanged since 0.2.18. Embedded subtitles from the player result are not written to omp.a unless OMP had asked for a different external subtitle
- [tech] Billing: one log line per finished or aborted POST /v1/search (time, source, HTTP status, duration, result count, Jackett indexer ok/fail/timeout counts, client disconnect). The device is the first 8 hex characters of sha256, with no token, query text, or keys

## 0.20.8-beta.2

- [phone] On the season page the backdrop no longer covers Find torrents for the season or the Episodes heading. The gap stays with and without the button, with the yellow air date and with a long title
- [phone] A card can be shared: an icon next to Back on a film, a series and a season, a long press on a poster in the catalog and in Want, and Tell friends in Settings. The text is the title, the year, a short line and a link to omp-player.online. An unreleased season says something like "Season 2 comes out Nov 8". Magnets and torrent hashes are never included
- [tv] A film or series link from omp-player.online opened on Android TV shows the card. A season in the link is selected when the card lists it. If the season or the title is missing, the series card or the catalog error stays on screen
- A dub and subtitles picked in 2160 Player are saved for a release that was just added too: the next episode starts with the same external subtitles (.ass), built-in audio or external dub
- [tv] Up from the cast row reaches the buttons even when they wrap onto a second row. Down from Continue reaches the episode list
- The playlist plays the episodes first and leaves NCOP, NCED and the Extras, SP and NC folders after them, so episode 1 opens as 1 of N
- [tech] Site: /t/movie/ID, /t/tv/ID and /t/tv/ID/s/N serve a card page with download buttons. Android App Links: an intent-filter for https://omp-player.online/t/ and assetlinks.json. The file has the release certificate SHA-256 from the v0.20.8-beta.1 APK and the debug certificate fingerprint. Open in OMP and an https link open the card only in a build that has this filter. The published 0.20.8-beta.1 APK does not, so deploying the site alone does not send that build to the card. Deploy site/ and the Caddyfile
- [tech] Fresh-release track memory: when the torrent is missing from the local library copy or is not grouped as a series yet, the server list is read and omp.a is written on that hash. A write error is logged (omp.tracks) instead of dropped. A built-in audio index is stored as omp.a.e and sent to 2160 Player as embedded:N, without clearing subtitles. playableFiles puts NCOP/NCED and Extras/SP/NC folders after the episodes. Release-card focus moves to the nearest row by button rectangles, including a wrapped second row and Down from Continue

## 0.20.8-beta.1

- Mine and Discover can show our own ads: a card the same size as its neighbours, with the Ad label, the advertiser and the erid. On the phone that is every Mine and Discover view, and between the rails on the Discover home. On a TV it is every Mine view and the Discover grid, and OK opens a QR code instead of the link. No ads in History or search, for subscribers, or on a TV linked to a subscribed phone. None in the first days after install, then one every few cards. With no banners configured, nothing is shown
- The support card, the FAQ and the site now say "OMP is free, ad-free with a subscription". The only paid part is still the OMP subscription (Jackett and JacRed). Boosty support does not turn it on
- [tech] Catalog ads: `settings.ads`, migration `003_ads` (`ad_images`, `ad_stats`, after the already shipped `002_monitor`), `GET /v1/ads-config`, `POST /v1/ads/event` with no device ids, and the Ads admin tab. The Android TV and webOS switches stay off until an admin turns them on. Android TV fetches the config with native HTTP, webOS with XHR; the public GETs answer `Access-Control-Allow-Origin: *` with no credentials
- [phone] Catalog season page: a large poster on a backdrop, the series title and the season beside it, and room between the poster, the button and Episodes. An episode is two lines: a clear number, a title of up to two lines, then the length and the status (not in the library, or the air date)
- [tv] Season page: a poster on a backdrop, the series title and Season N, and room between the header, the buttons and Episodes. An episode is two lines: a clear number, a title of up to two lines, then the length and the status (size, time left, or the air date)
- A release size now looks the same everywhere: "27.0 GB", with no "11.2 GB" in one place and "27,0 GB" in another. An empty field no longer leaves " · -" in the line
- [tv] The releases dialog footer names opening and deleting a release, not "mark watched"
- [tv] TV text is at least 24px. Test-mode code labels still follow the size slider
- [tv] Several releases of one film in the library are one card. They can be switched on the release screen. The same person is not repeated in the cast row
- [tv] Test-mode codes at the screen edge stay fully visible

## 0.20.7

- External dubs and subtitles that a release ships as separate files show in the release lists («+3 dubs, subtitles») and go to 2160 Player 0.2.17 or newer by themselves: every episode its own, the chosen dub is remembered for the series
- [phone] The built-in player is updated to 2160 Player 0.2.17: external dubs and subtitles, subtitles from «Load from file…» and MKV chapters on 32-bit devices work again
- [atv] An episode is no longer marked watched when 2160 Player closes before playback has started
- [tv] On a release card, D-pad Up from the cast row reaches Watch again
- External subtitles with no name (one .ass next to an episode, say) are remembered for the series
- Dubs and subtitles reach 2160 Player for a release just added from the search and started right away, too (folders like «Rus Sound/LostFilm», «Rus Subs», or files next to an episode). TorrServer preloads the chosen dub
- [phone] An unsupported external dub no longer stops the video: the embedded track plays and a warning shows; Back in the player closes the side panels
- [atv] The saved progress is not replaced with the duration when the player returns no position. Finishing the episode, or leaving near the end, still marks it watched
- [tv] On a catalog title card Up from the cast row reaches Find torrents; Up from the season row, the intro-skip row and the episode list also moves to the row above
- [phone] On a catalog season page a long title no longer slides under the status bar
- [lg] The release screen says honestly that separate dub files do not play on webOS: you hear the video track
- [atv] With the OMP player chosen, a release screen with separate dubs suggests switching to 2160 Player
- A film with heavy external tracks next to it (several DTS dubs, say) is no longer taken for a set of episodes
- [tech] `src/lib/externalTracks.ts`: the external tracks and subtitles of a release are matched to their episodes (SxxEyy, 1x02, E02, « - 02 », the same file name, season folders), the studio comes from the folder or the name suffix, ISO 639-2 language, forced/SDH flags, stable ids («a:rus:lostfilm»). `src/lib/externalTrackPick.ts` picks the start track. `src/player/externalTracks.ts` hands them to 2160 Player by Intent API §3.7 (2160 Player 0.2.17): every key in one object P2160_TRACKS, the native side only passes `tv.p2160.extra.*` extras and returns the asked result keys. `charset` goes with subtitles only; OMP sends no `delayMs` or `select`: AUDIO_SELECT / TEXT_SELECT set the start. The android/vendor/2160player submodule is bumped to v0.2.17 (f292a8b), player-core coordinate 0.2.17
- [tech] `TorrServerClient.get` keeps `file_stats` in knownFiles like `loadInfo`: the library copy of a release just added is the `add` answer without metadata, so `filesOfHash` returned []. `play2160` asks TorrServer for the files of queue releases this device has none of before the launch (`ensureQueueFiles`, at most 5 s; a screen left meanwhile opens no player). The series record keeps the external track id of subtitles with no name and language (`s.i`, «s:und:» or «s:und:#2»), `pickExternalSubtitle` finds them by it
- [tech] `saveP2160Result` marks watched only when the player reported a position of at least 90% of the duration. `ended` without that position no longer fills in the known duration. `Player2160.parseExtras` reads `tv.p2160.extra.POSITION`, `DURATION` and `WATCHED` (API 3.4)

## 0.20.7-beta.2

- 2160 Player gets the external dubs and subtitles again for a release added from the search and started right away: nothing went to the player before, since the new release's file list was not known yet
- External subtitles with no name and no language (one .ass next to an episode, say) are now remembered for the series when picked in 2160 Player, and come on in the next episodes
- [tech] `TorrServerClient.get` keeps `file_stats` in knownFiles like `loadInfo`: the library copy of a release just added is the `add` answer without metadata, so `filesOfHash` returned []. `play2160` asks TorrServer for the files of queue releases this device has none of before the launch (`ensureQueueFiles`, at most 5 s; a screen left meanwhile opens no player). The series record keeps the external track id of subtitles with no name and language (`s.i`, «s:und:» or «s:und:#2»), `pickExternalSubtitle` finds them by it

## 0.20.7-beta.1

- External dubs and subtitles that a release ships as separate files (folders like «Rus Sound/LostFilm», «Rus Subs», or files next to an episode) now show in the release lists: «+3 dubs, subtitles». On the phone in «Another release», «Releases (N)», the «Release» line and the release header; on the TV in «Torrents · N» and on the release screen. These files still never show as episodes
- 2160 Player gets those dubs and subtitles by itself: every episode its own files, at start the dub chosen for the series or the language from the settings, and a dub picked in the player is remembered for the whole series. TorrServer preloads the chosen dub. It needs 2160 Player 0.2.17 or newer; the phone's built-in player gets them the same way
- [phone] The built-in player is updated to 2160 Player 0.2.17: a release's external dubs and subtitles, an unsupported external dub no longer stops the video (the embedded track plays and a warning shows), subtitles from «Load from file…» work again, MKV chapters on 32-bit devices, Back closes the side panels
- [lg] The release screen says honestly that separate dub files do not play on webOS: you hear the video track
- [atv] With the OMP player chosen, a release screen with separate dubs suggests switching to 2160 Player
- A film with heavy external tracks next to it (several DTS dubs, say) is no longer taken for a set of episodes
- [tech] `src/lib/externalTracks.ts`: the external tracks and subtitles of a release are matched to their episodes (SxxEyy, 1x02, E02, « - 02 », the same file name, season folders), the studio comes from the folder or the name suffix, ISO 639-2 language, forced/SDH flags, stable ids («a:rus:lostfilm»). `src/lib/externalTrackPick.ts` picks the start track. `src/player/externalTracks.ts` hands them to 2160 Player by Intent API §3.7 (2160 Player 0.2.17): every key in one object P2160_TRACKS, the native side only passes `tv.p2160.extra.*` extras and returns the asked result keys. `charset` goes with subtitles only; OMP sends no `delayMs` or `select`: AUDIO_SELECT / TEXT_SELECT set the start. The android/vendor/2160player submodule is bumped to v0.2.17 (f292a8b), player-core coordinate 0.2.17

## 0.20.6

- «Change poster» on the phone and the TV: search TMDB by title, pick a poster variant, paste your own link or reset; a film with several releases gets the poster on all of them
- The automatic poster lookup is more accurate: a film is looked up among films of its year, found even when the release spells a Russian name without the letter yo, and by the English title from the release name; releases with no poster are tried again
- [phone] A film or series on one screen: seasons, episodes and releases (quality, size, seeds), one tap plays the next episode; several releases of one film are one card in «Mine»
- [phone] The «Search» tab replaces «Add»: «Mine», «Catalog» and «Sources» in one row, paste a link or magnet right there; «Continue watching» on top of «Mine»
- TorrServer over https: on a custom port, behind a proxy with a path, and with a self-signed certificate after you confirm its fingerprint
- The built-in TorrServer is updated to MatriX.147.2
- [phone] The built-in player is updated to 2160 Player 0.2.16: wider audio and subtitle panels, a buffering spinner, the elapsed time is no longer cut, and on films with chapters the remaining time is right-aligned again; AVI files (XviD/DivX with MP3 audio) play and seek with the right duration, and when a video codec can not be decoded the player names it instead of playing sound only
- [phone] Offline you get one clear «No internet», and the TV search does not run without Wi-Fi
- [phone] «History» skips plays that never started (0:00), one episode is one line; in landscape screens no longer go under the system bar
- [phone] The catalog on its side: a whole card shows, from the poster down to its caption, and a row holds as many cards as fit across. At the biggest size that is 5-6 instead of 2, more at the smaller sizes; «Mine» does the same for large and small tiles. Portrait is unchanged
- [phone] «OMP account» shows «Subscription until ...» right away; different films with similar titles no longer merge in «Mine»
- Help: a detailed guide to installing on Android over ADB without losing data
- Extra releases of a season can be deleted right from the releases list: on the phone a trash button on each release in «Another release» (and in «Releases (N)» of a film), on the TV the red key in «Torrents · N». Before a release goes, its watch marks, progress and intro skip move to the release that stays; the release playing on the TV can not be deleted; a pack holding other seasons is not deleted from the list
- [tv] «Torrents · N» shows the quality of each release, not only its size
- [phone] «Now on TV»: the title no longer repeats over the seek bar, the «Episodes» hint no longer covers the buttons, the bottom row no longer goes under the system bar, and the chapter list scrolls again; the bottom row of the remote pulled down from there also stays above the system bar
- [phone] Series episodes stay listed when a release is not answering: the phone shows the files it has already seen, and for a release never opened the season's episodes from TMDB (not playable). Releases added through OMP now keep their file list on TorrServer
- [phone] «Find better quality» shows the season and episodes of each series release: «S01 · 8 episodes»
- [tech] Android: https to TorrServer goes through OkHttp with TorrServerTrust (system CAs, then a pin per host:port)
- [tech] The poster is written with TorrServer `set` to every release of the film; tsp.posterTried keeps the try time, a TMDB key fingerprint and the search version
- [tech] The Telegram release post is a photo, a caption and buttons only; one bot @OMPBILLINGBOT for billing and posts, the admin bot and the parser monitor are removed
- [tech] Billing panel: a «Monitoring» tab (trackers, sites, Postgres, backup, containers) with Telegram alerts
- [tech] JacRed on the NUC: sync goes through WARP, the working config is kept on the host; ops/vps/deploy.sh runs on the NUC
- [tech] Release files are cached on the device (omp.knownFiles, up to 150 releases); a journal write adds TorrServer.Files to data when TorrServer did not save it (data already held omp.ts)

## 0.20.6-beta.11

- [phone] The built-in player is updated to 2160 Player 0.2.16: on films with chapters the remaining time is right-aligned again; AVI files (XviD/DivX with MP3 audio) play and seek with the right duration, and when a video codec can not be decoded the player names it instead of playing sound only
- Extra releases of a season can be deleted right from the releases list: on the phone a trash button on each release in «Another release» (and in «Releases (N)» of a film), on the TV the red key in «Torrents · N». Before a release goes, its watch marks, progress and intro skip move to the release that stays; the release playing on the TV can not be deleted; a pack holding other seasons is not deleted from the list
- [tv] «Torrents · N» shows the quality of each release, not only its size
- [phone] «Now on TV»: the title no longer repeats over the seek bar, the «Episodes» hint no longer covers the buttons, the bottom row no longer goes under the system bar, and the chapter list scrolls again; the bottom row of the remote pulled down from there also stays above the system bar
- [phone] Series episodes stay listed when a release is not answering: the phone shows the files it has already seen, and for a release never opened the season's episodes from TMDB (not playable). Releases added through OMP now keep their file list on TorrServer
- [phone] «Find better quality» shows the season and episodes of each series release: «S01 · 8 episodes»
- [phone] «Change poster»: the year in a result tile now has its own line under the title (as on the TV); a long title is cut, the year always shows
- Torrents without a poster that the automatic lookup found nothing for are searched once more with the new search (yo variants and the English title) without waiting a week
- [tech] Release files are cached on the device (omp.knownFiles, up to 150 releases); a journal write adds TorrServer.Files to data when TorrServer did not save it (data already held omp.ts)
- [tech] `tsp.posterTried` stores the search version (`POSTER_SEARCH_VERSION`, now 2); marks of another version are dropped

## 0.20.6-beta.10

- [phone] «Change poster»: search result tiles no longer run over each other, the title and year captions show
- The poster search finds a film even when the release title spells a Russian name without the letter yo (as many trackers do), and when nothing is found in Russian it searches by the English title from the release name (Supergirl.2026... - «Supergirl», 2026); in the automatic lookup and in «Change poster» on the phone and the TV
- [tech] Search order: the title, its variants with yo, the English title; all the typed searches (a film with its year, a series) first, then the multi search; titles are compared with yo read as ye

## 0.20.6-beta.9

- The built-in TorrServer is updated to MatriX.147.1
- [phone] «Change poster»: the picture button on the release screen is now always there, not only without a poster, and the long-press menu in «Mine» has the same item. Search TMDB by title (films or series of the same year first), pick one of the poster variants, «Paste a link» or «Reset (find automatically)»; a film with several releases gets the poster on all of them
- [tv] «Change poster» replaces «Another poster»: a poster grid with title search, the poster variants of the picked film or series, a link field and reset; all with the remote, and the poster shows on the phone too
- The automatic poster lookup is more accurate: a film is looked up among films of its year and a series among series, so a 2026 film no longer gets the poster of a series with the same name. Releases with no poster found are tried again after a week and after the TMDB key changes
- [tech] The poster is written with TorrServer `set` to every release of the film, each read again right before the write so the title and category are kept; an http:// link is accepted for the home network only; tsp.posterTried keeps the try time and a fingerprint of the TMDB key (FNV, never the key)

## 0.20.6-beta.8

- [phone] «Mine»: different films no longer merge into one card because of a year, quality or tags in the title (Supergirl, Signal One and Minions are separate again); releases of different TMDB films are never grouped, and the «Already in the library» hint is more accurate too
- [phone] Film screen with several releases: the «Release: ... · Change» line is replaced by a «Releases (N)» block - each release shows its quality, size and seeds, the current one is checked, a tap switches; «Files» below belong to the picked release
- TorrServer over https on a non-standard port (for example, https://ts.example.com:8443) and behind a reverse proxy with a path: an address without https:// is tried over both http and https (https first on ports 443, 8443 and 8091) and the one that answers is saved; errors and the server list show https://, and a refused certificate is named as such (#193)
- [atv] Android TV: TorrServer over https with a self-signed certificate - the first connect shows the certificate fingerprint and connects only after "Trust"; a changed certificate shows a warning. VLC cannot open such a server, the built-in player plays it (#193)
- [phone] Phone: TorrServer over https with a self-signed certificate connects after you confirm the certificate fingerprint; a changed certificate shows a warning, and the background subscription check uses the certificates already accepted (#193)
- [tech] Android: https requests to TorrServer go through native OkHttp with TorrServerTrust (system CAs, then a pin per host:port); the same trust is the HttpsURLConnection default, so Media3 and 2160 Player work without submodule changes; webOS still needs a trusted certificate

## 0.20.6-beta.7

- [phone] The built-in player is now 2160 Player 0.2.14: the elapsed time no longer clips while the file length is still unknown (buffering in portrait showed "3:2" instead of "3:29")

## 0.20.6-beta.6

- [phone] Test mode in landscape: row and poster labels no longer cover the filter chips and the bottom tab bar; a row label moves to a free spot, and labels of elements under the tab bar are not drawn
- [phone] Settings, "OMP account": with an active subscription the row shows "Subscribed until ..." right away instead of "Sign in"; a phone linked through Telegram sees "Checking sign-in…" instead of "Sign in" while the account is checked

## 0.20.6-beta.5

- [phone] With no TV chosen the main button is "Watch on the phone"; on a series page one tap starts the next unwatched episode, with "On the TV" next to it
- [phone] The "Add" tab is now "Search": one field with the "Mine", "Catalog" and "Sources" tabs; a link or magnet is pasted there too
- [phone] A series and its release on one screen: seasons, episodes and a "Release: 1080p · Change" line that opens "Another release"
- [phone] "Mine": a "Continue watching" row on top; "History" left the filters and opens from the header button or "All history"
- [phone] The "Remote" tab shows only when a TV is chosen
- [phone] Several releases of one movie in "Mine" are one card, and the release is picked inside with the "Release: ... · Change" line
- [phone] Sort and view are one sheet, and the button shows the current choice
- [phone] Settings: "Server on the phone" sits next to "Watch from"
- [phone] The built-in player is now 2160 Player 0.2.13: the "Audio track" and "Subtitles" panels are wider and labels no longer break mid-word; in landscape the time is aligned to the right
- [phone] 2160 Player: "LIVE" shows only for real live streams; while buffering a spinner replaces the play button
- [phone] 2160 Player: the error dialog closes the open panel and draws on an opaque backdrop; intro detection starts only after the stream has opened

## 0.20.6-beta.4

- [phone] Offline shows one honest "No internet" instead of "TMDB does not answer" and "Nothing found"; the source search does not offer a subscription when no source answered
- [phone] The TV search does not run without Wi-Fi, and on "Catalog" it runs without the "Searching..." line, so the poster grid no longer jumps; the "TV" screen says "No TVs found" and what to check after a search with no result
- [phone] "History": a start that never played (0:00) is no longer saved as a watch, and one episode of a show is shown as one row
- [phone] Landscape: screens keep off the side system bar, the bottom tab bar is lower
- [phone] "Mine": the sort button shows which order is on, a toast names the new sort or view after a change
- [phone] "Mine": a large clear button in search, an empty search field closes when you leave, "Nothing found" offers a tracker search; a poster without an image shows a letter instead of the name twice
- [phone] "News": the "Subscriptions" tab with its counter fits one line
- [phone] Release and series: no dangling "-" when seeds are unknown; the buttons over the backdrop are on a dark plate again
- [phone] "Another release" and "Find in better quality": sizes in one format ("11.2 GB"), the picked release is outlined
- [phone] Series, "Dub": "Change" turns into "Hide", and with no remembered dub there is no pointless "Default (reset)" item
- [phone] "Remote" without a TV: the search is a line in the "Connect a TV" card, not a separate line above it
- [phone] "Install OMP on the TV": a top gap, an aligned title, a normal "Enter IP manually" button
- [phone] Beta: test-mode labels sit on the edge of the element, see-through and smaller, and no longer cover switches and values; "Label size" shows only with test mode on; "Dub" and "Change" have codes
- [phone] "Another release": long release titles no longer run over the next row and the size and seeds line; each row grows to fit its title and the list scrolls
- [tv] "In better quality": all text in the dialog is at least 24px
- [phone] Help: a new answer "Install on Android with ADB" for the phone and TV boxes - developer mode, platform-tools, adb devices and adb connect, picking the APK by architecture, adb install -r without losing data, and the common errors
- [phone] Help: "App not installed" no longer says that 32 or 64 bits never block an install, and warns that uninstalling OMP erases its data; a new question "OMP subscription: Jackett and JacRed"
- [atv] Help: a full answer "Install on Android with ADB" (adb connect, picking the APK, errors); the built-in player is named 2160 Player
- [tech] Site: the FAQ has the ADB install steps (a #adb link opens the answer) and an "Is OMP free?" question about the OMP subscription
- [tech] Billing panel: a Monitoring tab with a table of checks (green or red status, time, 7-day history) and a "Check now" button
- [tech] Checks every 15 minutes (the interval is set in the tab): every Jackett and JacRed tracker directly and through WARP, search through Jackett, Cloudflare trace through WARP, Postgres, backup, bot polling, disk, the 4 public sites, Jackett, JacRed and TorrServer on the internal network
- [tech] Containers, restarts and memory through a read-only Docker proxy (new omp-docker-proxy container); the panel cannot restart anything
- [tech] Telegram alert through @OMPBILLINGBOT only after a second check 30 s later, once per problem, plus a «fixed» message
- [tech] Monitoring: site checks (public sites and trackers) pass on the response status and headers without downloading the whole page, so a slow body no longer reads as a timeout
- [tech] Monitoring: red first, fully green groups fold into one line ("Containers 12/12"); filter "All / Errors only / No alert", search by name, sorting by status, name, response time and check time; the choice is kept in the browser
- [tech] Monitoring: a "Recheck all errors" button runs only the red checks again
- [tech] ops/vps/deploy.sh works on the NUC: docker compose with docker-compose.nuc.yml, health checks over http on port 80, node --check in a container when the host has no node
- [tech] JacRed: the base syncs from sync.jacred.stream through WARP (globalproxy in jacred/init.yaml): the direct path from the NUC stalled and the base had not grown for 15 hours
- [tech] Monitoring: a "Recheck" button on a red row (that check only), run progress «N of M» with the start time, a state per row (checking, waiting for the retry, done) and a summary at the end
- [tech] JacRed on the NUC: the full running config is pinned in the host jacred/init.yaml (with globalproxy through WARP); the README explains that /app/init.yaml is the real config and that a JacRed admin save must be copied to the host
- [tech] JacRed on the NUC: a systemd timer copies the running config from the container to the host every minute (validated, with a backup, last 20 kept), so a JacRed admin save survives a restart
- [tech] Monitoring: a yellow "asks for a code" status for tracker sites that answer with a captcha or anti-bot page: no alert, not counted as an error, its own filter, group summary "12/12, 1 yellow"; a red tracker turning yellow closes its alert with an «asks for a code» note
- [tech] Monitoring: when a tracker site leaves out its intermediate certificate, the check fetches it through AIA like a browser and still verifies the full chain ("certificate fetched"); torrent.by is no longer red with a TLS error

## 0.20.6-beta.3

- Beta: "Label size" is now a px slider, labels are smaller by default
- [phone] Beta: labels from 8 to 24 px, default 12
- [tv] Beta: labels from 16 to 36 px in steps of 2, default 20; left and right change it, the row shows the value
- [atv] Beta: the Android TV player uses the same px size
- [tech] An old Small or Large choice moves to the nearest size, Medium becomes the new default

## 0.20.6-beta.2

- Beta: codes on posters, cards, rows, list rows, tabs and buttons (for example S01.R2.P#4 is the 4th poster in the 2nd row), an open window shows only its own
- Beta: "Label size" next to "Test mode": Small, Medium or Large
- Beta: the label size also applies in the Android TV player and the Cloudflare check window
- [tech] Element type table (R, P, C, L, T, B, I, G) in docs/screen-codes.md; npm run tv:install finds a beta IPK

## 0.20.6-beta.1

- [tv] Beta: "Test mode" in Settings shows codes for screens, dialogs and items (for example S05.3), the screen code in the corner can be copied
- [phone] Beta: "Test mode" on the phone too (item P11.19 in Settings), codes P and PD
- [atv] Beta: codes in the Android TV player too (A01, AD01-AD06)
- [tech] Screen code table in docs/screen-codes.md, a test keeps it in sync with the code
- [tech] Telegram release post without files: only photo, caption and buttons (builds and release page via buttons); the file replies, the file repost (telegram-fix: files) and the «forward it manually» log are removed
- [tech] Telegram release post without text links: the caption holds only the change bullets, the files and the GitHub release page are buttons only (new universal APK button), no separate message linking the big files
- [tech] One Telegram bot, @OMPBILLINGBOT, for billing and channel posts: billing requests its update types explicitly and deletes the «pinned a message» line itself; the release script no longer polls the bot
- [tech] Parser monitor (GitHub Actions) removed together with the admin bot's /status and /check; /stats and /ci no longer show it
- [tech] Billing: admin login works under BILLING_READONLY (in-memory sessions and tokens), /health uses backupEveryHours, a failed pg_dump sets pgBackupOk false and alerts immediately; bot deviceInfo only when showing devices.
- [tech] Billing: the admin user card and subscription list show the credit (RUB toward the next renewal)
- [tech] Billing: admin home shows counts of devices on new vs legacy tokens (prep for strict checks; flags stay off)
- [tech] The admin bot (Cloudflare Worker ops/admin-bot) is removed: /versions, /stats and /ci are no longer needed, the only OMP bot is @OMPBILLINGBOT

## 0.20.5

- Subscription: limit = base + bonus + bought, the bot shows the breakdown and the phone model
- Bot: Pay / Devices menu, unbind with confirmation, credit for a late payment
- [phone] Without an OMP subscription, up to 10 items in New → Subscriptions (extras paused)
- [phone] Clearer device disconnect and limit errors
- At most 2 device changes per 30 days
- [tech] Subscription: new self-renewing device keys
- [tech] Admin: devices and last seen, revoke, limit; the base limit is set in the admin, which also shows the breakdown and phone model
- [tech] Billing on Postgres 17: daily dumps, admin alert, SQLite path removed

## 0.20.4

- [lg] LG: tiles redesigned in every view: full-width grids, two-line titles that wrap by word, aligned list columns. Same on 1080p and 4K
- [lg] LG: tabs without clipped names, larger text, sharper posters on 4K, Settings and Help scroll to the end
- [atv] Android TV: OMP opens when the box powers on; Settings can turn it off
- Seed counts are labeled: tracker data in search, live connected seeds and peers on a torrent
- A release is added with the source's trackers instead of a bare hash, so seeds are found right away
- If a release sends nothing for a minute, OMP says it does not answer and offers Find in better quality
- [phone] New → Subscriptions: sort by date added (default), newest finds, name, quality, or longest without a find
- [phone] A series torrent shows "5 of 8 episodes" of the season from TMDB
- [phone] The connect-to-TV code fits a narrow screen and stays above the keyboard
- [phone] Server settings: tidy spacing and a TMDB key row
- [phone] Audiobooks: their own search, a player with lock-screen controls, speed and a sleep timer. The built-in player is 2160 Player 0.2.8
- [phone] First launch helps find TorrServer, hints appear once each
- The site has an English page
- [tech] The payment bot keeps admin login working when a second copy runs

## 0.20.4-beta.4

- [phone] First launch asks where TorrServer is: on this phone, on the home network, or a QR from the TV. Any step can be skipped
- [phone] Hints appear once: catalog search, Mine, Audiobooks, the audiobook player and the video player
- [phone] Settings: Show onboarding, and Reset hints
- [tv] Settings: Show onboarding opens the introduction again
- The public site has an English page and a language switch

## 0.20.4-beta.3

- [phone] An audiobook from the catalog, library, history or the menu opens in the audiobook player
- [phone] Audiobook speed works on Samsung: hardware audio offload is off
- [phone] Video background audio stays on until you turn it off
- A tracker that did not return the torrent file says so, without asking you to sign in
- [phone] This beta installs over the previous one: 0.20.4-beta.3 has its own Android version code

## 0.20.4-beta.2

- [phone] The built-in player is updated to 2160 Player 0.2.8. The screen stays on while a video is playing: the core setting is on by default
- [phone] An audiobook and a video stay on separate sessions, so the lock-screen buttons do not mix
- [tech] The Android build pins commons-io 2.18.0 and commons-lang3 3.18.0, so the old SMB copies stay out of the app
- [phone] Audiobooks: search classifies MP3, M4B, AAC, FLAC and a narrator credit as audiobooks, and FB2, EPUB, PDF and DJVU as e-books
- [phone] Book card: when the file list is missing because there are few seeds, Retry asks again
- [phone] Audiobook player: after an error the current track starts again, and the button layout stays put
- [phone] The notification and the lock screen show track N of M and previous and next chapter

## 0.20.4-beta.1

- [phone] Audiobooks: search in audiobook mode, and the books already added
- [phone] Audiobook player: playback with lock-screen controls, speed and a sleep timer

## 0.20.3

- The built-in TorrServer is updated to MatriX.147

## 0.20.2

- [phone] TMDB key: a v3 API key is accepted, and Clear removes a stored v4 token. Discover separates a rejected key from a server that does not answer
- [tv] Discover reads the same TMDB v3 key and drops an empty key cache
- [phone] Settings: account, viewing, search and the app stay on the main screen; technical options move under Advanced
- [tv] Settings use the same groups: everyday choices first, the rest under Advanced
- Subscription search: Jackett asks its indexers in parallel, so one slow indexer no longer uses up the whole timeout
- JacRed: a Latin query that returns only a few exact names is searched again without the last two letters
- Audiobooks: a release marked as an audiobook, with a narrator credit, or as m4b is filed under Audiobooks and labeled Audiobook. Jackett and JacRed can search that mode: category 3030 and the trackers that file audiobooks under books or other

## 0.20.2-beta.2

- same as beta.1 (beta.1 did not build: the TMDB key was visible to tests)

## 0.20.2-beta.1

- [phone] TMDB key: a v3 API key is accepted, and a stored v4 token can be cleared. Discover separates a rejected key from a server that does not answer
- [tv] Discover reads the same TMDB v3 key and drops an empty key cache
- [phone] Settings: account, viewing, search and the app stay on the main screen; technical options move under Advanced
- [tv] Settings use the same groups: everyday choices first, the rest under Advanced

## 0.20.1

- [phone] Discover: TMDB-style home (trending, popular, in theatres, upcoming, on TV, top rated); posters show again after you return to the tab
- [phone] With no TV selected, Catalog, Remote and Settings list the TVs already found; one tap connects
- TorrServer search on the LAN is faster: saved addresses and likely hosts first; on the phone a server shows up as soon as it answers
- [phone] Plain HTTP stays inside the LAN. TLS to a TV and an Android TV Box pins the certificate on first connect; a different one asks "Trust the new one" and does not fall back to plain HTTP
- [atv] Plain HTTP stays inside the LAN, same as on the phone
- [tv] TLS to a TV and an Android TV Box pins the certificate on first connect
- The phone-to-TV pairing code is 6 digits
- [phone] Now playing: full-width poster from the top of the screen, soft fade into the background; the screen and swipes stay portrait-only
- [phone] History: the phone/TV filter sits inside the list. Add: magnet is a button, sources and filters share one row. Settings: one yellow update button, Video player on its own screen
- [phone] OMP Jackett and JacRed: search and download only through the subscription; keys are not in the app
- [phone] Backup: skipping a TorrServer update stays on this phone
- [tech] The subscription admin is in Russian: activation codes stay out of bulk lists, the wallet is masked, there is a filter for subscriptions expiring within 7 days, and notices go to administrators
- The public site on a narrow phone: platform labels wrap, and the download button shortens

## 0.20.1-beta.15

- [phone] Plain HTTP stays inside the LAN: cleartext to public addresses is blocked
- [atv] Plain HTTP stays inside the LAN, same as on the phone
- [phone] TLS to a TV and an Android TV Box: the certificate is pinned on first connect (TOFU); a different one asks "Trust the new one" and does not fall back to plain HTTP
- [phone] Discover: posters show again after you return to the tab
- [phone] With no TV selected, Catalog, Remote and Settings list the TVs already found; one tap connects
- TorrServer search on the LAN is faster: saved addresses and likely hosts first; on the phone a server shows up as soon as it answers
- [tech] The magnet-add test waits until the poster is stored

## 0.20.1-beta.14

- same as beta.11 (beta.13: changelog window keeps 0.17.0 again)

## 0.20.1-beta.13

- same as beta.11 (beta.12: changelog text must not look like platform markers)

## 0.20.1-beta.12

- same as beta.11 (CodeSheet tests for 6 digits; changelog markers without stacked platform tags)

## 0.20.1-beta.11

- [tv] TV and Android TV Box TLS: TOFU certificate pin (no trust-all)
- [phone] TV and Android TV Box TLS: TOFU pin; cleartext to public IPs blocked; ControlServer accepts LAN only
- phone-to-TV pairing code is 6 digits
- [tech] CI: Actions pinned to commit SHAs; ADMIN_CHAT_ID is a Worker secret only

## 0.20.1-beta.10

- same as beta.8 (beta.9: changelog window; build - CatalogClient.home stub in overflowHarness)

## 0.20.1-beta.9

- same as beta.8 (release failed: changelog window pushed out the 0.17.0 news feed rename)

## 0.20.1-beta.8

- [phone] Now playing: full-width poster from the top of the screen, soft fade into the background; screen and swipes stay portrait-only
- [phone] backup: TorrServer update skip stays on-device (unblocks the beta.7 build)

## 0.20.1-beta.7

- [phone] Discover: TMDB-style home rails - trending, popular, in theatres, upcoming, on TV, top rated; sort and filters open the grid

## 0.20.1-beta.6

- [phone] Now playing: poster as a depth window - three layers at different speeds, top-aligned to width, bottom fades into the background

## 0.20.1-beta.5

- [phone] Now playing: poster with a 3D parallax tilt from the gyroscope and a finger, the picture shifts on its own layer

## 0.20.1-beta.4

- [phone] Discover: poster skeleton until loaded; no "new episode" badge on TMDB tiles
- [phone] History: phone/TV filter as a segment inside the list; chips in one horizontal row
- [phone] Add: magnet as a button, not a link; sources and filters in one row
- [phone] Settings: one yellow update CTA; Wi-Fi as grey text; Video player on its own screen

## 0.20.1-beta.3

- same as beta.1 (release failed: ompJackett test types)

## 0.20.1-beta.2

- same as beta.1 (release failed: changelog window dropped 0.17.0)

## 0.20.1-beta.1

- [phone] OMP Jackett and JacRed: search and download only through billing (`/v1/search`, `/v1/torrent`); keys removed from the APK
- [tech] «Services» tab - Jackett/JacRed/TorrServer health, enable/disable for subscribers, masked secrets
- [tech] bot: user vs admin pads (`/admin`, «As user»)
- [tech] user card - message in Telegram; support chat scroll; page scrollbar hidden in the admin UI
- [tech] VPS: WARP proxy for the Telegram Bot API; search rate limit

## 0.20.0

- [atv] Built-in player on the 2160 Player engine: 4K, HDR, Dolby Vision as HDR10 without a DV decoder; AC3/E-AC3/DTS/TrueHD passthrough or FFmpeg decode; more formats (M2TS, software decode). VLC and Auto remain
- [atv] Night audio (yellow key and player menu); Info panel - remote Info key and menu
- [phone] Watch on the phone - built-in 2160 Player in OMP (resume, Skip marks, episodes, PiP). Video player: Built-in / 2160 Player / Android picker. Background audio
- [phone] Series card in Discover: dates and status, genres, Watch on TV, creators and cast, seasons on their own screen, similar titles, poster pick; season card with progress
- [phone] Now on TV: swipe down for the remote, up for the release’s episodes, sideways on an episode to play on the TV; swipe hints; remote settings from the deck
- [phone] TV keyboard overlays the remote; fast native TorrServer LAN search (ports 8090 and 5665)
- [phone] Jackett and JacRed OMP on one subscription (keys in the app, search over HTTPS); @OMPBILLINGBOT - payment, code, Telegram link

## 0.20.0-beta.19

- same as beta.18 (release failed: Now on TV seek and the changelog window)

## 0.20.0-beta.18

- [phone] TorrServer search on start: native multithreaded TCP scan of the /24 (ports 8090 and 5665), then a short /echo only on open ports
- [phone] Now on TV: swipe hints (remote / episodes), episode swipe with highlight; remote settings open from the deck too
- [phone] TV keyboard overlays the remote without shrinking the pad
- [tech] support chat shows the Telegram nick next to the user id; “End dialog” notifies the bot

## 0.20.0-beta.17

- [phone] Jackett and JacRed on one subscription: keys in the app, search over HTTPS
- [tech] admin panel sign-in through Telegram (adminTelegramIds); password stays as a fallback

## 0.20.0-beta.16

- same as beta.15 (release failed: typecheck)
- [phone] Watch on TV labels the episode S01E01 again

## 0.20.0-beta.15

- same as beta.13-14 (release failed: the in-app changelog window dropped 0.17.0)

## 0.20.0-beta.14

- same as beta.13 (release failed: card and Telegram tests)
- [phone] A chosen series poster is kept in the settings backup

## 0.20.0-beta.13

- [phone] Series card in Discover: dates and status, all genres, Watch on TV, creators and cast apart, each season on its own screen, similar titles, poster choice
- [phone] Season card: its own poster, episodes with file size or air date, a progress bar
- [phone] Now on TV: swipe down opens the remote, swipe up the episodes of this release, swipe an episode sideways to play it on the TV

## 0.20.0-beta.12

- same as beta.10-11 (release failed: billingPost type)

## 0.20.0-beta.11

- same as beta.10 (release failed: CHANGELOG/backup tests)

## 0.20.0-beta.10

- [phone] Jackett OMP: subscription end date refreshes from the server after admin grants days
- [phone] Billing: prefer https://billing.omp-player.online, fall back to the NAS on LAN
- [tech] React+shadcn admin; alerts always visible; Cloudflare Tunnel (HTTP/2) for omp-player.online

## 0.20.0-beta.9

- same as beta.7-8 (beta.8 had broken Cyrillic in the update notes)

## 0.20.0-beta.8

- same as beta.7 (release built, but the What’s new text had a bad encoding)

## 0.20.0-beta.7

- [tech] Admin panel on Preact + Pico; SQLite storage (migrates from state.json)
- [phone] Jackett OMP shows Telegram link status and can unlink
- [phone] Settings: sources and TV first, then server, player, and updates

## 0.20.0-beta.6

- [phone] Link Telegram to the device and a subscription cabinet; a code from the bot opens OMP and fills itself in (`omp://billing`)
- [ops] User and admin cabinets in @OMPBILLINGBOT; «Open in OMP» link; OMP Billing tile in ZimaOS
- [phone] A deep-link subscription code is excluded from the settings backup

## 0.20.0-beta.5

- same as beta.6 (release did not build: backup allowlist test)

## 0.20.0-beta.4

- [phone] OMP Jackett: enter a subscription code and search through the server with no address or key on the phone; a link to the @OMPBILLINGBOT bot for payment and the code
- [ops] @OMPBILLINGBOT: Status, Subscribe, Renew, Promo, Code, Help buttons; 1-day promos; admin panel with promos and summary

## 0.20.0-beta.2

- [phone] The built-in player keeps the screen on while a video is playing
- [phone] The season card and the release card always show the current seeds and peers, including zeros
- [tv] The series screen shows the current seeds and peers of the release under the season
- [phone] A long release title fits the header: the header grows with the text, up to six lines
- [phone] When a release has no poster of its own, the season shows the season or series poster from TMDB
- [phone] On the server screen, a TorrServer that is installed on the phone but stopped can be started. When the network scan finds nothing, OMP offers to install TorrServer on this device

## 0.20.0-beta.1

- [atv] A new engine for the built-in player: 2160 Player inside OMP. 4K and HDR; Dolby Vision on a box without a Dolby Vision decoder plays as HDR10. AC3, E-AC3, DTS and TrueHD go to the receiver as they are, and when the TV does not accept them they are decoded, with no switch to VLC. More formats: Blu-ray M2TS remuxes (TrueHD, LPCM, DTS-HD), and video the box cannot decode in hardware is decoded in software. VLC and the Auto mode stay. The APK is about 20 MB larger for it (the universal one 30 MB)
- [atv] Night sound on the yellow key and in the player menu: loud scenes are quieter, dialogue is clearer. While it is on the sound is stereo; turn it off and the receiver gets multichannel again. The choice is remembered
- [atv] The player's Info panel is on the remote's Info key and in the player menu (yellow now turns night sound on and off)
- [phone] "Watch on the phone" opens the built-in 2160 Player screen right inside OMP: from the resume point, with the Skip marks, all episodes of the release and the next episode, and picture-in-picture. Video player: "Built-in" (the default), "2160 Player (app)" or "Android chooser". The APK is about 20 MB larger for it (the universal one 30 MB)
- [phone] "Background audio" under Video player: the sound keeps playing with the screen off and after the picture-in-picture window is closed, with controls in the notification shade and on the lock screen. Off by default

## 0.19.0

- [tv] Cast and directors on Discover cards and the series and movie screens: press one for the filmography with a biography; titles already in Library are highlighted, with an «In library» filter
- [phone] Cast and directors with filmography and biography, on Discover and on the series and movie screens in Library
- [tv] Default dub per series: OMP remembers the dub picked in the player for the next episodes; shown and changeable on the series screen ("Dub: HDRezka · 5.1")
- [tv] Colour keys in the player: red for dub, green for subtitles, yellow for Info, blue for the menu; the Info panel shows HDR, codec, seeds, speed, bitrate and buffer
- [phone] The Android TV remote drives the whole box: Home, volume, menu and media keys, via Google TV Remote with the code from the screen or via network debugging
- [phone] Rename a TV by long-pressing its name on the Remote screen
- [tv] Release search: "Movie" / "Series · S02 · 1-8 of 8" badges and an "All / Movies / Series" filter
- [phone] Release search: badges and the "All / Movies / Series" filter, and "Watch on the phone" on found releases
- [tv] Series and release screens: the announced episodes after the last one ("S02E08 · out Oct 8"); season chips read "10 episodes · watched 1"
- [tv] The TorrServer address has OMP's own keypad (digits, ".", ":", http://, https://) and is cleaned of TV-keyboard look-alikes; Android TV hints about a VPN when no server answers
- [phone] The server address has OMP's own keypad docked at the bottom
- [atv] 2160 Player as the video player (Settings, Video player): with the resume point, skipped intros and all episodes of the release
- [tv] Discover cards and the series screen: the backdrop spans the top of the screen with soft fades
- [tv] The device name under the logo ("Dune HD", the TV's name); top bar button labels show as a chip under the button
- FAQ: connecting and installing on Xiaomi, "The TV cannot reach TorrServer but the phone can"; betas have a BETA band on the icon

## 0.18.2

- Updates are checked at every OMP launch and when you come back to the app (before: at most once in 6 hours, so a new version could stay unnoticed for long)
- While an update is not installed, «Settings» carries a dot, and Settings shows a button with the new version instead of «Check for updates», also after «Later»

## 0.18.0

- [tv] The TV library works like the phone's: short titles, a series is one tile, a series screen with the TMDB overview, status and episode names
- [tv] «Discover» on the TV: new releases from TMDB, film and series cards, «Want to watch» and «In better quality»
- [lg] The LG TV searches torrent sites through the phone: RuTracker, NNM-Club, Kinozal and others, with your sign-ins
- [tv] «New» and «Subscriptions» on the TV: OMP's findings from the phone - new episodes, better quality, torrents for subscriptions
- [phone] «Search for the TV»: the phone searches torrents and watches subscriptions for the TV in the background

### Library and series on the TV

- [tv] TV (LG and Android TV): library tiles show short titles instead of the tracker string; a series is one tile with its TMDB status («Airing», «Ended», «Canceled») and the number of torrents
- [tv] Header icons show their name when selected; the hint bar no longer covers the last row
- [tv] A new series screen: a TMDB backdrop, overview, status with the next episode date, seasons switched with the remote, episode names, progress. «Watch» continues where you stopped and asks «Continue / From the start», «Torrents · N» opens the series' torrents
- [tv] On the torrent screen you can rename a torrent and pick another poster from TMDB
- [tv] «Help» in Settings: answers to common questions right on the TV, links shown as QR codes

### «Discover» and «Want to watch»

- [tv] On the TV: the «Discover» tab shows new releases from TMDB with sort and filters (genre, year, country, rating), title search and an «In the library» mark on the ones you already have
- [tv] A title card for films and series: overview, rating, cast, seasons with «Find torrents», «Open in the library»
- [tv] The «Want to watch» list on the TV: the yellow key on a tile adds to it, the «Want» filter shows it
- [tv] «In better quality» on the torrent and series screens: finds a better release and replaces the old one keeping watch positions, or adds it alongside

### Torrent search through the phone

- [phone] «Search for the TV» in Settings: the phone searches torrents for the LG TV in the background, even with OMP closed, with a quiet status-bar icon
- [lg] The LG TV searches torrent sites through the phone (RuTracker, NNM-Club, Kinozal and others, with your sign-ins), even when OMP is closed on the phone; the phone gets a «Search for the TV» switch and a quiet notification
- [lg] A new search screen on the TV: quality badges, posters, sorting, «also on ...», «already in the library»
- [lg] «Search sources» on LG: the phone's sites with their state and switches
- [lg] Without a phone the TV searches through TorrServer (Rutor, Jackett) and says so

### «New» and subscriptions

- [tv] «New» on the TV: OMP's findings from the phone, with new episodes, better quality and torrents for subscriptions; new episodes replace the old season torrent right away, «Replace» swaps in the better one - watch positions are kept
- [tv] «Subscriptions» on the TV: check now, notify on/off, «in better quality», remove
- [tv] «Follow new episodes» and «follow better quality» work right from the TV; «Want to watch» on the TV becomes an OMP subscription on the phone
- [atv] The «Control from the phone» badge in the Android TV player now shows briefly on a phone command instead of all the time
- [phone] The TV sees the phone's subscriptions and findings (through «Search for the TV»)

## 0.17.0

- [phone] «Discover» in «Catalog»: new films and series from TMDB, sorting and filters
- [phone] «Mine»: one series, one card; the series screen with its status and episode names
- [phone] An episode «Calendar» and digital release dates on tiles and cards
- [phone] «Find in better quality» for films and series: replacing in place keeps your watch positions
- [phone] A new LG-style «Remote»: D-pad, colour keys, volume, «Back», «Home», «Menu»
- [phone] Search filters for torrents: resolution, HDR, source, voice-over, subtitles, season
- [phone] Install assistant and FAQ: how to put OMP on Xiaomi, Sber and Yandex TVs and boxes

### Catalog and «Discover»

- [phone] Two-finger zoom in «Catalog» and «Discover» (2, 3 or 4 posters per row): one step per gesture with a smooth transition - cards move to their new places and the text stays sharp
- [phone] «Catalog»: delete from the menu on a long press, with several torrents selectable at once
- [phone] Scrolling: «Back» and the tabs return to the same place; on the TV the focus returns to the item you left, and scrolling inside a window no longer scrolls the screen behind it
- [phone] «Back»: on other tabs it opens «Catalog», in «Discover» it goes to «Mine», on «Mine» a second press minimizes OMP
- [phone] Tab header: one compact row on all tabs; the status bar (clock, battery) no longer blends into the posters while scrolling
- [phone] «Discover» in «Catalog»: the «Mine / Discover» switch shows new films and series from TMDB, with search by title. A card has the description, the rating and the cast, and a series has season chips with the list of episodes. «Find torrents» (for a film or a season) searches your sources, «Open in library» leads to what you already have, «Want to watch» subscribes you to a torrent in «New». It needs a TMDB key in the TorrServer settings (or its mirror)
- [phone] «Discover»: sorting (popular, by rating, by release date, most anticipated) and filters (genre, year, country, minimum rating); talk shows, news and reality are hidden by default; type and year under the poster, long titles neatly cut at two lines; after you come back from a card, «Discover» stays where it was

### Dates and «Calendar»

- [phone] «New» → «Calendar»: the episodes of the next 30 days by day for the series in «Mine» and subscriptions; several episodes of a day in one row «S13E07-E08»; the ones out are marked «out» - «Watch» or «Find»
- [phone] «Discover»: dates on the tiles - «digital Nov 12», «in cinemas since Oct 3», «new episode Oct 8»; the «Digital soon» sort lists films by their digital date in the next 60 days
- [phone] Film card: «Cinema · Digital · Disc» with dates; series card: «Upcoming episodes»; the series screen shows announced episodes as muted rows «7. Pyramid · out Oct 8»
- [phone] A release's category is checked by itself: a series in «Films» moves to «Series», an album to «Music»

### Android TV and boxes

- [tv] Boxes with an old system WebView (for example Dune HD) no longer open on a blank screen, and the remote moves the focus
- [tv] 4K on boxes with little memory no longer stops after 10 seconds; if VLC cannot start a file, the player offers to go back to the built-in one
- [tv] A clear error for a wrong TorrServer address; a box names itself «maker model» instead of a code
- [tv] «What's new» lists only what concerns this device
- [tv] The colour keys of a box remote work as on LG; before an update OMP explains where to allow the install and continues it by itself when you come back

### Mine and series

- [phone] «Mine»: short, readable titles instead of the tracker string («Dark Matter · season 2 · episodes 1-6 of 10»), a compact header - the «Mine / Discover» switch shares a row with the buttons, smaller chips
- [phone] «Mine»: a series' seasons are grouped into one card, by any of their names, including torrents titled only in English or with the English name after brackets («Russian name (season 3…) / Star Trek…»); different series sharing a network or a voice-over («/ AMC», «/ BBC») stay apart; the card takes its name in the interface language (English in English, Russian in Russian)
- [phone] The torrent card is compact: poster, three lines, round ＋ and ▶TV; details, category and the full title are in a sheet on tap
- [phone] The series screen: a TMDB backdrop, years · rating · genres, overview, seasons with episode count and year, missing seasons with «Find torrents»
- [phone] Series screen: a long press on a torrent - «Open», «Watch on TV», «Rename», «Delete» and «Keep only this one» (deletes the season's other torrents, never multi-season packs)
- [phone] Watching an episode counts in every torrent of the series: watched S04E01 in 1080p - it is marked in 4K too, and «Watch on TV» goes on with the next one
- [phone] Torrent screen: episode names from TMDB, season chips to switch seasons; «Skip» is folded into one row, and there is a single «Monitoring» block
- [phone] «Find in better quality» for films and series: a warning when seeds are few, a note for multi-season packs, clear reasons when it fails, «Cancel»; replacing in place keeps your watch positions

### Search and sources

- Search filters for torrents: resolution, HDR, source, «Hide camrips», size, seeds, voice-over, Russian subtitles, season
- «Add»: search first, the magnet link is tucked behind «Add by magnet link» under it and opens the field in place
- «Search sources»: one row style - only › and the switch on the right, «Sign in» and «Sign out» as a link in the status line; «Sign in» right on the site row (Kinozal, rustorka, NNM-Club), rutracker gets its site screen too (including «Send the sign-in to the TV»); one list of sites, short hints under a site that Cloudflare has blocked. «No account? Sign up» on the phone, a QR code on the TV
- Browser sign-in on NNM-Club: an ad on the site's page no longer pulls the sign-in window away - taps on the fields work and the keyboard opens; the sign-in page fits the screen width and can be zoomed with two fingers
- torrent.by: works on the phone (the site leaves out an intermediate certificate, OMP now carries it itself; a certificate error says «Site certificate error» instead of «not responding»); a clear message when it has blocked your IP and an «Enter the code» button; fewer background requests
- rutracker: a lost sign-in now asks to «Sign in» instead of «The site is closed by a browser check»; rutracker can pass the Cloudflare check like Kinozal and NNM-Club; the log shows why a site failed (response code, sign-in or check page)
- In the FAQ: «What is «Discover»», «Search filters for torrents», «Better quality», «torrent.by asks for a code»; the answers about Cloudflare, sign-in and accounts are updated (NNM-Club too)

### New and monitoring

- [phone] «Better quality»: for subscriptions («Better quality only») and for films from the catalog OMP reports when a torrent in better quality is out. «Replace» right from the notification; a «Better quality» section in «New»; switches in «Monitoring», in the subscription and in the film card
- [phone] Subscriptions: search over subscriptions and found torrents, sorting, «Check now» for a single subscription; «Monitoring settings» is the gear in the «New» header and a button at the bottom
- [phone] «New»: the buttons are round, refresh replaces «Check now», and monitoring is a separate icon; in «New» and in search results: short titles, quality badges and posters

### Remote

- [phone] «Remote» connects to the last TV by itself, says when a TV does not answer, and switches between several TVs and boxes with one tap
- [phone] «Remote», «Buttons» mode, like an LG remote: D-pad, colour keys (red, green, yellow, blue), round «Back», «Home», «Menu», a volume rocker, «Pause» with ±10 s and a «Keyboard / Mute» rocker; the colour keys and «Mute» work on LG TVs. The header matches the other tabs («Remote», the TV name and state); in «Touchpad» mode the pad takes the free space, with «Back · Home · Menu · Keyboard», playback keys and volume below
- [phone] The touchpad has no scroll strip: scrolling the page on the TV is a two-finger scroll

### Fixes

- Content no longer hides under the tab bar, the bar hides while the keyboard is open and stays above the cards
- «Name (2026)» in «Mine» reads «Name · 2026»; the series screen opens on the requested season
- In the English interface a series badge in «Mine» could say «new season» instead of the next episode date - the series was searched on TMDB by its Russian name
- The chips of the chosen filters in «Add» («4K», «seeds ≥ 20») centre their text like the others

## 0.17.0-beta.8

- [phone] «Remote» connects to the last TV by itself: a TV that is saved but not selected (after the install assistant or a settings restore) no longer needs a trip to «Settings → TV»
- [phone] When the TV does not answer, «Remote» says «… does not answer - turn the TV on» with «Retry»
- [phone] Several TVs and boxes: tap the name in «Remote» for the saved list and switch with one tap, without pairing again

## 0.17.0-beta.7

- Android TV boxes with an old system WebView (for example Dune HD) no longer open OMP on a blank screen, and the remote moves the focus on them
- 4K on boxes with little memory (128 MB per app) no longer stops after 10 seconds with «Could not play the video»; if memory still runs out, «Auto» continues the video in VLC at the same place
- [tv] If VLC cannot start a file within 20 seconds, the player offers «Back to the built-in player» or waiting
- [tv] Connecting to TorrServer: a wrong address or port shows «Could not connect to … - check the address and port» instead of nothing; the address field opens a Latin keyboard for addresses
- [tv] A box names itself by the device name from its settings or «maker model», not a code like «tv175v»
- [tv] A site behind a Cloudflare check in TV search is one short sentence: sign in on the phone in «Search sources»
- «What's new» lists only what concerns this device: TV changes on the TV, phone changes on the phone
- [phone] «Digital soon»: films are ordered by their digital date, every tile has a date, old films show their real year
- [phone] «Calendar»: no repeated date on the right, no placeholder names like «Episode 7», several episodes of a day in one row «S13E07-E08»
- [phone] «Mine»: series show a clean name («Dark Matter», season and episodes on the line below), no «· 2 releases» in the name; dates everywhere as «Oct 8»
- [phone] Series screen: episodes show the code and size without the file name; announced episodes of the season follow as muted rows «7. Pyramid · out Oct 8»
- [phone] «Now on TV», the mini player and «Where to watch?» name the series and the episode («Dark Matter · S02E01 · Quiet Life»), not the file
- [phone] The release menu on a long press names the quality («Spirit Master · 4K WEB-DL»); sizes everywhere as «5.1 GB»
- [phone] «Search sources»: spacing between sections, an opaque backing under the status bar, a clearer Jackett card («key from TorrServer» - «Connect» connects at once)
- [phone] Small things: no «0 seeds» when the number is unknown; text links stand out; the keyboard closes after a search; the «Connect TV» button on «Remote» is centred

## 0.17.0-beta.6

- [phone] «New» → «Calendar»: the episodes of the next 30 days by day («Today», «Tomorrow», «Thu, Oct 8») for the series in «Mine» and series subscriptions; the ones out in the last 3 days are marked «out» - «Watch» when monitoring already found a release, «Find» otherwise; pull down to refresh
- [phone] «Discover»: dates on the tiles - «digital Nov 12», «in cinemas since Oct 3», «new episode Oct 8», «season 2 - Nov 15»
- [phone] «Discover»: a new «Coming to digital» sort - films released digitally in the next 60 days
- [phone] Film card: «Cinemas · Digital · Disc» release dates (the ones to come highlighted); series card: «Upcoming episodes» with dates
- [phone] «Add»: when a site is behind a Cloudflare check, lost its sign-in or fails its certificate, the warning has an «Open … settings» button that goes straight to that site's page with «Sign in» and the check bypass
- [phone] Several releases of one thing: on the series screen, a season with two or more releases shows each one's quality, episode (or file) count and size - a tap opens the release menu; after an add OMP says «Already in the library: 4K · 9.7 GB» (films too). OMP never deletes anything by itself. A release with episode files filed under «Movies» joins its series card
- The torrent category is checked automatically: a series with episodes filed under «Movies» moves to «Series», an album to «Music», an empty category is filled; a category picked by hand in «Add» is never changed; each fix is a line in the log

## 0.17.0-beta.5

- [phone] «Remote», «Buttons» mode, like an LG remote: D-pad, colour keys (red, green, yellow, blue), round «Back», «Home», «Menu», a volume rocker, «Pause» with ±10 s and a «Keyboard / Mute» rocker; the colour keys and «Mute» work on LG TVs
- [phone] «Mine»: a series' torrents form one card by any of their names, even when the English one comes after brackets («Russian name (season 3…) / Star Trek…»); different series sharing a network or a voice-over («/ AMC», «/ BBC») stay apart
- [phone] A series card takes its name in the interface language: the English name in English, the Russian name in Russian
- rutracker: a lost sign-in now asks to «Sign in» instead of «The site is closed by a browser check»; rutracker can pass the Cloudflare check like Kinozal and NNM-Club; the log shows why a site failed (response code, sign-in or check page)

## 0.17.0-beta.4

- [phone] A new «Remote»: the header matches the other tabs («Remote», the TV name and state), a big D-pad with side keys - keyboard and «Back» on the left, volume on the right; in «Touchpad» mode the pad takes the free space, with «Back · Home · Menu · Keyboard», playback keys and volume below
- [phone] Series screen: a long press on a torrent - «Open», «Watch on TV», «Rename», «Delete» and «Keep only this one» (deletes the season's other torrents, never multi-season packs)
- [phone] Watching an episode counts in every torrent of the series: watched S04E01 in 1080p - it is marked in 4K too, and «Watch on TV» goes on with the next one
- [phone] «Back»: on other tabs it opens «Catalog», in «Discover» it goes to «Mine», on «Mine» a second press minimizes OMP
- [phone] Fixed: in the English interface a series badge in «Mine» could say «new season» instead of the next episode date - the series was searched on TMDB by its Russian name

## 0.17.0-beta.3

- [phone] «Mine»: a series torrent titled only in English («Star Trek: Strange New Worlds / S2…») now joins the card of the torrents titled «Russian / Original»; the card takes its title from the torrent named in both languages
- [phone] The status bar (clock, battery) no longer blends into the posters while scrolling - a dark strip lies under it
- [phone] Fixed: the chips of the chosen filters in «Add» («4K», «seeds ≥ 20») centre their text like the others

## 0.17.0-beta.2

- [phone] «Discover»: sorting (popular, by rating, by release date, most anticipated) and filters (genre, year, country, minimum rating); talk shows, news and reality are hidden by default; type and year under the poster, long titles neatly cut at two lines; 2, 3 or 4 posters per row
- [phone] «Mine»: short, readable titles instead of the tracker string («Dark Matter · season 2 · episodes 1-6 of 10»), a compact header - the «Mine / Discover» switch shares a row with the buttons, smaller chips
- [phone] Two-finger zoom in «Catalog»: one step per gesture with a smooth transition - cards move to their new places and the text stays sharp
- [phone] «Search sources»: one row style - only › and the switch on the right, «Sign in» and «Sign out» as a link in the status line; rutracker gets its site screen too (including «Send the sign-in to the TV»)
- [phone] torrent.by works on the phone again: the site leaves out an intermediate certificate, OMP now carries it itself; a certificate error says «Site certificate error» instead of «not responding»
- [phone] Browser sign-in: an ad on a site's page (NNM-Club, for example) no longer pulls the sign-in window away - taps on the fields work and the keyboard opens; the sign-in page fits the screen width and can be zoomed with two fingers
- [phone] Tab header: one compact row on all tabs. In «New» the buttons are round, refresh replaces «Check now», and monitoring is a separate icon
- [phone] «Add»: search first, the magnet link is tucked behind «Add by magnet link» under it and opens the field in place
- [phone] «New» and search results: short titles, quality badges and posters
- [phone] The torrent card is compact: poster, three lines, round ＋ and ▶TV; details, category and the full title are in a sheet on tap
- [phone] «Mine»: a series' seasons are grouped into one card. The series screen: a TMDB backdrop, years · rating · genres, overview, seasons with episode count and year, missing seasons with «Find torrents»
- [phone] Torrent screen: episode names from TMDB, season chips to switch seasons
- [phone] «Find in better quality» for films and series: a warning when seeds are few, a note for multi-season packs, clear reasons when it fails, «Cancel»; replacing in place keeps your watch positions
- [phone] Fixed: content no longer hides under the tab bar, the bar hides while the keyboard is open and stays above the cards; «Name (2026)» in «Mine» reads «Name · 2026»; the series screen opens on the requested season

## 0.17.0-beta.1

- [phone] “Discover” in “Catalog”: the “Mine / Discover” switch shows new films and series from TMDB, with search by title. A card has the description, the rating and the cast, and a series has season chips with the list of episodes. “Find torrents” (for a film or a season) searches your sources, “Open in library” leads to what you already have, “Want to watch” subscribes you to a torrent in “New”. The scale changes with two fingers (the view in “Mine”, 2 or 3 posters in “Discover”); after you come back from a card, “Discover” stays where it was. It needs a TMDB key in the TorrServer settings (or its mirror)
- [phone] Search filters for torrents: resolution, HDR, source, “Hide camrips”, size, seeds, voice-over, Russian subtitles, season
- [phone] “Better quality”: for subscriptions (“Better quality only”) and for films from the catalog OMP reports when a torrent in better quality is out. “Replace” right from the notification; a “Better quality” section in “New”; switches in “Monitoring”, in the subscription and in the film card
- [phone] Subscriptions: search over subscriptions and found torrents, sorting, “Check now” for a single subscription; “Monitoring settings” is the gear in the “New” header and a button at the bottom
- [phone] “Catalog”: delete from the menu on a long press, with several torrents selectable at once
- [phone] Torrent screen: “Skip” is folded into one row, and there is a single “Monitoring” block
- Search sources: “Sign in” right on the site row (Kinozal, rustorka, NNM-Club), sign-in with the browser on NNM-Club, one list of sites, short hints under a site that Cloudflare has blocked. “No account? Sign up” on the phone, a QR code on the TV, answers in the FAQ. torrent.by: a clear message when it has blocked your IP and an “Enter the code” button; fewer background requests
- Scrolling: “Back” and the tabs return to the same place; on the TV the focus returns to the item you left, and scrolling inside a window no longer scrolls the screen behind it
- [phone] Phone remote: the scroll strip on the touchpad is removed - scrolling the page on the TV is a two-finger scroll
- [phone] In the FAQ: “What is “Discover””, “Search filters for torrents”, “Better quality”, “torrent.by asks for a code”; the answers about Cloudflare, sign-in and accounts are updated (NNM-Club too)

## 0.16.0

- English: the whole app on the phone, LG and Android TV, the native Android screens, notifications, the FAQ and What's new. The language follows the device or is chosen in Settings → Language; the phone passes it to the TV
- Update installation errors are shown as one clear message

## 0.16.0-beta.1

- English: the whole app on the phone, LG and Android TV, the native Android screens, the FAQ and What's new. The language follows the device or is chosen in Settings → Language; the phone passes it to the TV

## 0.15.5

- Beta versions: a "Get beta versions" switch (on the phone: Settings → "Update"; on the TV: "Update" → "Beta versions"). A beta arrives as a regular update, and when the stable version is released it replaces the beta; with the switch off, the beta stays until the next stable version
- The FAQ now covers beta versions

## 0.15.4

- The built-in TorrServer is updated to MatriX.145.2

## 0.15.3

- Phone remote: the touchpad now has a scroll strip on the right. Slide a finger up or down along it to scroll the page on the TV; turn it off in the touchpad settings ("Scroll strip")

## 0.15.2

- "Sign in with browser" on rutracker: the window closes by itself after you sign in (OMP could not see the sign-in that rutracker keeps for the forum only)
- Password sign-in blocked by a Cloudflare check (Kinozal, rustorka, rutracker): the hint "The site is blocked by a Cloudflare check - sign in with the browser", and the "Sign in with browser" button becomes the main one, on the phone and on the TV

## 0.15.1

- Phone: the Back button closes an open list or window (search sources, sorting, tracker sign-in and others) instead of minimizing the app
- "Sign in with browser" (rutracker, Kinozal, rustorka): the window says it will close by itself after you sign in; while OMP checks the sign-in it shows "Checking sign-in…"; if the sign-in is not confirmed, a message and a "Check again" button appear; after sign-in, "Signed in to …"

## 0.15.0

- Android TV: a choice of two players, the built-in one (now with the FFmpeg decoder: DTS, AC3, E-AC3, TrueHD) and VLC (ASS subtitles with styles, almost all formats); Settings → "Player", where the "Auto" mode switches to VLC when needed
- Jackett and Prowlarr directly: OMP finds them on the network, shows the state of each tracker and passes the connections to Android TV
- Kinozal and rustorka are back: sign-in, including "Sign in with browser" for a captcha, Kinozal mirrors, passing the sign-in to the TV
- Bypassing the Cloudflare check for these sites (a switch, off by default): with a hidden window, FlareSolverr as a fallback, a checkbox on the screen; on the TV, "Pass on the phone"
- APKs per architecture: arm64, armv7 and a universal one; all builds are published in the Telegram channel
- The built-in TorrServer is no longer part of the APK: on first launch on the phone, OMP downloads it from GitHub (about 61 MB, better over Wi‑Fi) and verifies the checksum; on Android 10 and newer the server is started through the system loader, and Settings shows "Update" when a new version is released
- Player on the TV: the player menu item "Player: Built-in → switch to VLC" changes the player for one torrent and remembers the choice; switching keeps the position, audio and subtitles, and the journal entry has no file name. If VLC cannot start on the device, the "VLC" item is inactive. "Play" after the end of an episode starts the next one, and a minute before the end TorrServer prepares the next episode in advance
- Audio: the built-in player first uses the hardware decoder or passthrough to the receiver and only then FFmpeg; VLC always decodes audio to PCM
- Jackett and Prowlarr: Settings → "Search sources" → "Indexers", a network search once a day and with the "Search the network" button (on mobile data it suggests connecting to Wi‑Fi), the API key is kept in secure storage and never reaches the journal or the backup, states "works", "sign-in needed", "Cloudflare", "not responding", "state unknown" (Jackett with a password); the "Torznab (TorrServer)" source is hidden when the same Jackett is connected directly
- Cloudflare: the bypass can be turned on for each site separately, with a warning that it may violate the site's rules; the state "check passed · valid until …"; a request from the TV arrives on the phone as the notification "The TV asks to pass a check"; FlareSolverr: address, "Find on the network", "Check", and a Docker guide in the FAQ
- Kinozal and rustorka: off by default, each has a page with sign-in and the Cloudflare bypass; the login and password are stored encrypted, a browser sign-in lasts about 30 days; connections, sign-ins and Cloudflare switches are passed to Android TV with the "Send to TV" button
- Clear names: if a torrent has a technical name (a hash, a folder name), OMP picks a readable one from its files; on the phone the torrent card has "Rename"
- In-app hints: instead of "connect through Jackett", they point to the Cloudflare bypass switch and to Jackett or Prowlarr; on a captcha at sign-in, "Sign in with browser" is offered
- Releases: in the Telegram channel every build up to 50 MB is attached as a file, larger ones as a link to GitHub
- FAQ: about the player (built-in and VLC, "Auto", DTS and passthrough), "Which APK to download", Jackett and Prowlarr directly, FlareSolverr, Cloudflare and "Pass on the phone", signing in to Kinozal and rustorka, clear names
