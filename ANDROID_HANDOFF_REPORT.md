# Buvaki Native Android App — Complete Handoff Report for Antigravity

**Prepared:** December 27, 2026  
**Target Platform:** Android (Native Kotlin + Jetpack Compose + Media3 / ExoPlayer)  
**Architecture:** **Hybrid** — Direct Firebase SDK (Auth, Firestore, Storage, FCM) + Lightweight Cloudflare Worker API (`https://buvaki.com/api/*`)  
**Recommended Package Name:** `com.buvaki.app` *(permanent once published on Google Play)*  
**Live Domain:** `https://buvaki.com` (`www.buvaki.com`)

---

## 1. Architecture Summary (Hybrid Pathway)

Use **direct Firebase SDK** from Android for lower latency (1 network hop + persistent gRPC connection + local cache), real-time updates, and direct resumable uploads/downloads—while keeping secret/edge-only operations on the existing Cloudflare Worker.

- **Direct Firebase SDK handles:**
  - Google Sign-In Authentication (via Android Credential Manager → `FirebaseAuth`)
  - Reading/writing `users`, `posts`, `comments`, `votes`, `notifications`, `searchQueries`, `subBuvakis`, `mediaAssets`
  - Resumable video & thumbnail uploads straight to Firebase Storage (`pistabish.firebasestorage.app`)
  - Direct video streaming & offline download caching via **AndroidX Media3** (no CORS proxy needed on native Android)
  - Real-time listeners for **notifications** and active **comment threads** only (use paginated one-shot `.get()` calls for feeds to control Firestore read costs)
- **Cloudflare Worker (`https://buvaki.com/api/*`) handles:**
  - `GET /api/location/country` — Geo-IP country detection for the **Near You** feed tab
  - `POST /api/translate` — Server-side translation (keeps API keys off the client)
  - `GET /api/security/cloudflare-status` & `POST /api/security/verify-turnstile` (optional anti-abuse)

> **Important Codebase Warning:** The web repo contains a legacy Express router (`server/apiRouter.ts`) built for an old Python desktop prototype. Those `/api/v1/*` routes are **NOT** deployed on live `buvaki.com` (`worker/index.ts` only serves the 5 routes above). Do **not** point Android at `/api/v1/longs` or `/api/v1/auth/*`—use direct Firebase SDK instead.

---

## 2. Exact Firebase Configuration (CRITICAL)

Because Antigravity already has access to Firebase project **`pistabish`**, register a new Android app inside it, download `google-services.json` into `app/`, and add **SHA-1 + SHA-256** fingerprints (Debug keystore, Release upload key, and later Play App Signing key).

| Key | Value |
| :--- | :--- |
| **Project ID** | `pistabish` |
| **Named Firestore Database ID** | **`ai-studio-buvaki-dea4d151-0e4e-49e3-9810-c403ad1c9072`** |
| **Storage Bucket** | `pistabish.firebasestorage.app` |
| **Auth Domain** | `pistabish.firebaseapp.com` |
| **Messaging Sender ID** | `177976066586` |
| **Web OAuth Client ID** *(for Credential Manager `setServerClientId`)* | `177976066586-1bv7jbsog095bepin5qk3c7mdqo4f11g.apps.googleusercontent.com` |
| **Web App ID** *(reference only — generate Android App ID in Console)* | `1:177976066586:web:a58f8460a625a91e8247a3` |

### Critical Initialization Gotcha
Buvaki does **NOT** use the `(default)` Firestore database. If you forget the database ID, the Android app will silently connect to an empty database:

```kotlin
// ALWAYS pass the named database ID
val db: FirebaseFirestore = Firebase.firestore(
    app = Firebase.app,
    databaseId = "ai-studio-buvaki-dea4d151-0e4e-49e3-9810-c403ad1c9072"
)

val storage: FirebaseStorage = Firebase.storage("gs://pistabish.firebasestorage.app")
val auth: FirebaseAuth = Firebase.auth
```

Enable offline Firestore persistence (default on Android, or configure explicit cache size) so previously loaded metadata opens instantaneously.

---

## 3. Design System, Brand Tokens & Assets

### Color Palette (Light Editorial Theme)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| Background / Surface | `#FFFFFF` | Primary canvas, cards, top app bar |
| Primary Ink | `#0F0F0F` | Titles, active tab underline, primary CTA (`Follow`, `Publish`) |
| Secondary / Muted Ink | `#606060` | Metadata, view counts, timestamps, inactive tabs |
| Brand Crimson / Pink | `#FE1860` | Logo viewfinder & solid rounded play square, scrubber bar, active highlight border |
| Subtle Surface Pill | `#F2F2F2` | Action buttons (Like, Save, Offline, Share), `History` / `Downloads` chips |
| Border / Divider | `#E5E5E5` | Input outlines, thin horizontal separators |
| Offline Pixel Dark | `#535353` | Monochrome pixel spider, cables, clouds, score text |
| Offline Pixel Light | `#858585` / `#D8D8D8` | Back 4 spider legs / faint ground pebbles & clouds |

### Typography
- **UI Body & Headings:** `Roboto` (matches web `font-family: "Roboto", "YouTube Sans", Arial, sans-serif`)
- **Wordmark (`buvaki`):** `Ubuntu` Bold (`700`), lowercase, tight tracking
- **Offline Game Counter:** Crisp monospace pixel font (`HI 00000  00000`)

### Exact Logo Vector Path (Convert to Android `VectorDrawable` `100×100`)
Source: `src/components/Logo.tsx` (`BuvakiMark`) & `public/favicon.svg`
- Outer viewfinder corner brackets (`stroke="#fe1860"`, `strokeWidth="5.6"`, round cap/join):  
  `M 9.8 25.5 L 9.8 14.5 Q 9.8 9.8 14.5 9.8 L 25.5 9.8 M 74.5 9.8 L 85.5 9.8 Q 90.2 9.8 90.2 14.5 L 90.2 25.5 M 9.8 74.5 L 9.8 85.5 Q 9.8 90.2 14.5 90.2 L 25.5 90.2 M 74.5 90.2 L 85.5 90.2 Q 90.2 90.2 90.2 85.5 L 90.2 74.5`
- Solid rounded square with transparent play cutout (`fill="#fe1860"`, `fillType="evenOdd"`):  
  `M 26 18.75 H 74 A 7.25 7.25 0 0 1 81.25 26 V 74 A 7.25 7.25 0 0 1 74 81.25 H 26 A 7.25 7.25 0 0 1 18.75 74 V 26 A 7.25 7.25 0 0 1 26 18.75 Z M 37.5 36.8 C 37.5 32.5 42.1 29.9 45.8 32.1 L 65.1 45.3 C 68.5 47.4 68.5 52.6 65.1 54.7 L 45.8 67.9 C 42.1 70.1 37.5 67.5 37.5 63.2 Z`
- Master 2048×2048 transparent PNG: `public/assets/aistudio/Gemini_Generated_Image_528705db6b0bc186_bfe7476a.png`


### Existing Brand & Sticker Assets in Web Repo
Reuse these directly inside Android `res/` or `assets/`:
- **App Icons:** `public/favicon-512x512.png`, `public/pwa-maskable-512x512.png` (for Android adaptive icon foreground), `public/favicon-192x192.png`, `public/favicon.svg`
- **Custom "Bejies" Strawberry Stickers (75 PNGs):** `public/bejies/`
  - **Faces (25):** `bejie_cute.png`, `bejie_cheer.png`, `bejie_cool.png`, `bejie_cry.png`, `bejie_angry.png`, `bejie_confused.png`, `bejie_shock.png`, `bejie_happy.png`, `bejie_sleepy.png`, `bejie_dizzy.png`, `bejie_yell.png`, `bejie_meh.png`, `bejie_sparkle.png`, `bejie_think.png`, `bejie_thumbsup.png`, `bejie_love.png`, `bejie_nervous.png`, `bejie_panic.png`, `bejie_smug.png`, `bejie_vibe.png`, `bejie_drool.png`, `bejie_peek.png`, `bejie_ko.png`, `bejie_fire.png`, `bejie_smile.png`
  - **Hands (25):** `bejie_hand_*.png` (`up`, `down`, `peace`, `rock`, `ok`, `hi`, `wave`, `right`, `left`, `pointup`, `pointdown`, `fist`, `power`, `palm`, `four`, `five`, `crossed`, `shaka`, `snap`, `fingerheart`, `giveheart`, `holdheart`, `pat`, `crown`, `star`)
  - **Items (25):** `bejie_item_*.png` (`strawberry`, `crown`, `ribbon`, `bowtie`, `headphones`, `glasses`, `shades`, `beanie`, `cap`, `hoodie`, `scarf`, `tote`, `backpack`, `drink`, `mug`, `phone`, `watch`, `ring`, `bracelet`, `necklace`, `choker`, `earrings`, `hairclip`, `belt`, `keychain`)
  - **Shortcode Format:** Stored in Firestore comment strings as `:bejie_love:`, `:bejie_hand_peace:`, etc. (defined in `src/lib/bejies.ts`). Render inline with Compose `InlineTextContent` inside comment text and composer!

---

## 4. Visual Reference Mockups & Screen Specifications

> *Note: The mockups below are generated visual layout references to match Buvaki's exact palette, spacing, and hierarchy. Ignore placeholder/sample strings inside the generated images and implement all copy from the specs below.*

### 4.1 Home Video Feed (`HomeScreen`)
![Buvaki Android Home Feed Mockup](src/assets/images/buvaki_android_home_1798408173022.jpg)

- **Top App Bar:** White background with subtle faint pale-red decorative doodles (`NavKawaiiDoodles.tsx` style). Left: Pink viewfinder logo + `buvaki` wordmark. Right: Search (expands with voice search + recent & community suggestions), `+` Create/Upload, Heart Notifications (white-filled heart outline + unread red dot badge), 3-dots menu (`Downloads`, `Language`, `Sign in`/`Sign out`).
- **Feed Filter Tabs:** `For you` (default, active `#0F0F0F` underline), `Latest`, `Near You` with tiny uppercase country code superscript (e.g., `KE`, `US`, fetched from `GET /api/location/country`).
- **Video Cards:** 16:9 widescreen thumbnail (`10.dp` corner radius), dark bottom-right duration pill, circular creator avatar, 2-line bold title (`#0F0F0F`), muted metadata line (`Creator · 1.2K views · 3h ago · 84 likes`). Note singular/plural formatting: **`1 view`** (not `1 views`).
- **Bottom Footer (subtle, muted):** `About · Contact · Privacy Policy · Terms · © 2026 Buvaki`.
- **Offline Behavior:** When no internet is available, swap the feed cleanly for the **Offline Spider Runner Game** (Section 4.6) while keeping the top bar, bottom-left `You're offline · Downloads` floating pill, and minimal legal footer.

---

### 4.2 Watch Page (`WatchScreen`)
![Buvaki Android Watch Screen Mockup](src/assets/images/buvaki_android_watch_1798408174444.jpg)

- **Video Player (Media3 `ExoPlayer`):** Full-width 16:9 edge-to-edge top player.
  - Controls: Play/Pause, Next, seek bar (`#FF235A`), timestamp (`02:14 / 12:48`), **Autoplay toggle** (persisted globally, default `true`), playback speed selector (`0.25×`–`4×` forward; mirror `1×` default), fullscreen landscape rotation, Picture-in-Picture (PiP), and background audio optional toggle.
  - **Up Next Overlay:** When a video finishes and Autoplay is ON, display a **10-second countdown overlay** with thumbnail, title, `Play now`, and `Cancel`.
  - **No device export:** Never save MP4s to public gallery/Downloads folders.
- **Metadata & Actions:** Bold 2-line title, views + relative/exact date, Creator row (avatar, name, followers count, black `Follow`/`Following` toggle), scrollable action pills (`Like`, `Save`, `Offline` download w/ progress %, `Share` deep link `https://buvaki.com/watch/{postId}`, `Report`).
- **Right/Bottom Tabs:** `Related` (ranked by `mode = 'related'`) and `Comments` (real-time Firestore listener).
- **Comment Composer:** Inline Bejie sticker picker (3 packs: Faces, Hands, Items) + true inline sticker rendering inside the input box and comment thread.
- **View Counter:** Increment `posts/{postId}.viewsCount` by exactly `+1` once per watch session (allowed even when signed out by Firestore rules).

---

### 4.3 Offline Downloads (`DownloadsScreen`)
![Buvaki Android Downloads Screen Mockup](src/assets/images/buvaki_android_downloads_1798408174998.jpg)

- **Storage Rule (App-Private Only):** Store downloaded videos + thumbnails using **Media3 `DownloadService` + `DownloadManager` + `SimpleCache`** inside **`context.filesDir`** (app-private internal storage). Never write to `/sdcard/Download` or MediaStore so videos play strictly inside Buvaki.
- **29-Day Online Check-In Lease:**
  - Constants: `OFFLINE_LEASE_DAYS = 29` (`29L * 24 * 60 * 60 * 1000` ms).
  - Store `downloadedAt` and `lastVerifiedOnlineAt` per download in Room/DataStore.
  - On app launch, network reconnect, or manual refresh tap, send a real lightweight HTTP ping (e.g., `HEAD https://buvaki.com/favicon.ico`) and update `lastVerifiedOnlineAt = now` on success.
  - If `now - max(lastVerifiedOnlineAt, downloadedAt) >= 29 days`, mark the download **expired**: dim/grayscale thumbnail, overlay padlock + `Connect to renew`, block offline playback until online check-in succeeds.
- **UI Elements:** Back bar + `Downloads` + Clear-all trash button, thin storage usage card (`Stored in app · X MB`, 29-day note, renew button), card list with duration pill, file size, days remaining, and delete button.

---

### 4.4 Creator Profile (`ProfileScreen`)
![Buvaki Android Profile Screen Mockup](src/assets/images/buvaki_android_profile_1798408178105.jpg)

- **Header:** Back button, edit pencil (own profile only), 3-dots menu (`Settings`, `Account deletion`, `Sign out`, `Report` on other profiles).
- **Identity:** Circular avatar, display name, `@handle`, bio, `followersCount · videoCount`.
- **Own Profile Shortcuts:** Light-gray `History` button (opens local watch history modal/screen with delete item / clear all), `Downloads` button (navigates to `DownloadsScreen`), and black `+ Upload` pill.
- **Other Creator Profile:** Black `Follow` / `Following` toggle (updates `users/{me}.followingIds` + increments/decrements `users/{target}.followersCount` + creates `follow` notification).
- **Tabs:** `Videos`, `Saved` (from `users/{uid}.savedPostIds`), `Following` (list of followed creators).
- **Video Deletion (own videos):** Confirm dialog → delete Firestore `posts/{id}`, `mediaAssets/{mediaId}`, and Firebase Storage blob.

---

### 4.5 Upload / Create Video (`CreateScreen`)
![Buvaki Android Upload Screen Mockup](src/assets/images/buvaki_android_create_1798408177086.jpg)

- **Auth Gate:** Prompt Google Sign-In if signed out.
- **Video Selection:** Android Photo Picker (`PickVisualMedia(VideoOnly)`), max **300 MB**, extract duration via `MediaMetadataRetriever`.
- **Thumbnail Selection:** Extract 3 auto-generated frame thumbnails (e.g., 10%, 40%, 70% marks) with `#FF235A` selected border + `+ Custom` image picker option. Compress to WebP/JPEG (quality ~82%).
- **Form Fields:**
  - `Description` (multi-line; first non-empty line auto-derives `title`, max 80 chars, else falls back to cleaned filename)
  - `#Tags` (normalize to lowercase/alphanumeric `#tag`, max 32 chars each)
  - Attach user's detected `country` (2-letter uppercase ISO) and `language` (primary code, e.g., `en`).
- **Upload Flow:** Resumable upload to `uploads/{uid}/{uuid}.mp4` and thumbnail to `uploads/{uid}/{uuid}_thumb.webp` on `pistabish.firebasestorage.app`, create `mediaAssets` doc, create `posts` doc with `type = "long"`, `isLong = true`, `authorId = auth.uid`.

---

### 4.6 Offline Spider Runner Game (`OfflineSpiderGame`)
![Buvaki Android Offline Spider Game Mockup](src/assets/images/buvaki_android_offline_1798408179145.jpg)

Keep this screen **ultra-minimalist** (Chrome-Dino inspired, zero clutter—no extra cards, headers, or stat boxes around the canvas):
- **Visible chrome ONLY:** Top minimal navbar, centered monochrome pixel runner on pure `#FFFFFF`, bottom-left floating dark pill (`You're offline · Downloads` → opens `DownloadsScreen`), bottom legal links (`About · Contact · Privacy · Terms`).
- **Idle State:** Crisp corner cobweb + dangling spider SVG/Canvas icon, text `Tap to play`, small muted uppercase `YOU ARE OFFLINE`.
- **Active Gameplay (`Canvas` in Jetpack Compose):**
  - Logical coordinate space: `720 × 200`, `GROUND_Y = 166`, `SPIDER_X = 72`, `SPIDER_HEIGHT = 26`
  - Physics: `GRAVITY = 1780`, `JUMP_VELOCITY = -605`, `BASE_SPEED = 290`, `MAX_SPEED = 560`
  - **Spider sprite MUST have 8 distinct animated pixel legs:** 4 slightly lighter back legs (`#858585`, drawn behind body) + 4 darker front legs (`#535353`, alternating tetrapod stride on ground, spread mid-jump).
  - **Obstacles:** Frayed curved broken pixel cables (`variant` 0, 1, 2).
  - **Collectibles:** Floating pixel `video` play-box icons & `web` icons along jump arcs that add bonus score and persist lifetime stats in `DataStore` (`bestScore`, `totalVideos`, `totalWeb`).
  - **HUD:** Top-right monospace `HI 00000  00000` only; subtle `GAME OVER` + restart icon on crash.

---

### 4.7 Legal & Attribution Pages
- Routes/screens: `About`, `Contact`, `Privacy Policy`, `Terms of Service` (also mirrored at `https://buvaki.com/about`, `/contact`, `/privacy`, `/terms`).
- **Important Attribution Rule:** Keep founder attribution (**Jun Yasin**) and dual copyright (`©JunYasin · ©buvaki (YYYY). All rights reserved.`) strictly **inside** the legal documents—never in the main Home feed footer (which stays `© 2026 Buvaki`).

---

## 5. Complete Firestore Schema (Named DB)

### `users/{userId}`
```kotlin
data class UserProfile(
    val id: String = "",
    val username: String = "",
    val handle: String = "",            // e.g. "@username"
    val avatar: String = "",
    val coverPhoto: String? = null,
    val bio: String = "",
    val karma: Long = 0,
    val badges: List<String> = emptyList(),
    val joinedDate: String = "",
    val status: String = "online",      // online | idle | dnd | offline
    val country: String? = null,        // ISO 2-letter uppercase
    val preferredLanguage: String? = null,
    val followingIds: List<String> = emptyList(),
    val followersCount: Long = 0,
    val savedPostIds: List<String> = emptyList(),
    val isProfileCompleted: Boolean = false,
    val createdAt: String? = null
)
```

### `posts/{postId}`
```kotlin
data class PostItem(
    val id: String = "",
    val subBuvakiId: String = "",
    val subBuvakiName: String = "",
    val authorId: String = "",
    val author: AuthorSummary? = null,  // Embedded {id, username, handle, avatar}
    val mediaId: String? = null,
    val title: String = "",
    val content: String = "",
    val type: String = "long",          // long | video | short | text | image | link | poll
    val imageUrl: String? = null,
    val videoUrl: String? = null,
    val duration: String? = null,       // e.g. "12:48"
    val isShort: Boolean = false,
    val isLong: Boolean = true,
    val score: Long = 0,                // Likes count
    val commentCount: Long = 0,
    val viewsCount: Long = 0,
    val bookmarkCount: Long = 0,
    val downloadCount: Long = 0,
    val shareCount: Long = 0,
    val tags: List<String> = emptyList(),
    val country: String? = null,        // ISO 2-letter uppercase
    val language: String? = null,       // primary code e.g. "en"
    val category: String? = null,
    val timestamp: String = "",
    val createdAt: String? = null,
    val createdAtEpoch: Long? = null
)
```

### Other Collections
- **`comments/{commentId}`:** `id`, `postId`, `authorId`, `author`, `content` *(supports `:bejie_*:` shortcodes)*, `timestamp`, `createdAt`, `createdAtEpoch`, `score`, `parentId?`
- **`votes/{voteId}`:** `id`, `userId`, `targetId`, `targetType`, `vote` (`"up"` | `"down"`)
- **`notifications/{notificationId}`:**
  - **Strict allowed fields on CREATE:** `recipientId`, `actorId` (`== auth.uid`), `actorName` (≤60), `actorAvatar?` (≤500), `type` (`"follow"` | `"like"` | `"comment"`), `title` (≤120), `message` (≤240), `read` (`false`), `timestamp`, `createdAtEpoch` (int > 0), `targetPostId?`, `targetUserId?`.
  - Cannot notify self (`recipientId != auth.uid`).
- **`searchQueries/{queryId}`:**
  - Doc ID matches `^[a-z0-9_]+$` (length 2–80).
  - Exact keys: `query` (2–80), `normalized` (2–80), `terms` (list, 1–12 strings), `count` (int ≥ 1, increments strictly by `+1`), `lastSearchedAt` (int epoch ms), optional `country` (`^[A-Z]{2}$`).
- **`mediaAssets/{mediaId}`:** `id`, `ownerId`, `postId?`, `url`, `type`, `createdAt`, `status`
- **`subBuvakis/{subId}`:** `id`, `name`, `displayName`, `description`, `memberCount`, `icon`, `bannerColor`, `category`, `createdBy`, `createdAt`

---

## 6. Security Rules Audit (Action Required Before Play Launch)

Current status from `firestore.rules` & `storage.rules`:
- **Already hardened:** `users`, `posts` (note: unauthenticated `viewsCount` +1 is allowed), `notifications`, `searchQueries`.
- **MUST be tightened before public Android launch** *(currently permissive in web prototype)*:
  - `comments/{commentId}` — currently `allow create/update: if isAuthenticated() || true; allow delete: if true;` → Restrict create/update/delete to `isAuthenticated()` and owner (`authorId == request.auth.uid`).
  - `votes/{voteId}` — currently `allow write: if isAuthenticated() || true;` → Restrict to `isAuthenticated()` and `userId == request.auth.uid`.
  - `subBuvakis/{subId}` — restrict `create` to `isAuthenticated()`.
  - `mediaAssets/{mediaId}` — restrict `create` to `isAuthenticated() && request.resource.data.ownerId == request.auth.uid`.
  - `chatMessages/{messageId}` — restrict `create` to `isAuthenticated() && request.resource.data.authorId == request.auth.uid`.
  - `storage.rules` — currently allows unauthenticated uploads `< 300 MB` → Restrict `write` to `request.auth != null && request.auth.uid == userId && request.resource.size < 300 * 1024 * 1024`.

---

## 7. Core Business Logic to Port Faithfully

### 7.1 Weighted Feed Ranking (`src/lib/ranking.ts`)
Modes: `for-you`, `latest`, `local` (`Near You`), `related`.
- **Engagement (max `35`):** `raw = likes*4 + comments*5 + bookmarks*6 + shares*5 + downloads*4 + log10(views + 1)*10`; `score = min(35, log10(raw + 1) * 14)`.
- **Freshness (max `30`):** `30 / (1 + ageDays / 7)`.
- **Geo Boost:** Exact country match = `+20` (`+55` in `local` mode); same region group = `+10` (`+28` in `local` mode).
  - Region clusters: East/Central Africa (`KE,UG,TZ,RW,BI,ET,SS,SO,CD`), West Africa (`NG,GH,SN,CI,CM`), Southern Africa (`ZA,ZM,ZW,MZ,BW,NA`), North Africa (`EG,MA,DZ,TN,LY`), North America (`US,CA`), Latin America (`MX,BR,AR,CO,PE,CL`), Europe (`GB,IE,FR,DE,ES,IT,NL,BE,CH,AT,SE,NO,DK,FI,PL,PT,GR`), Middle East (`AE,SA,QA,KW,OM,BH,JO,IL,TR`), South Asia (`IN,PK,BD,LK,NP`), SE Asia (`SG,MY,ID,PH,TH,VN`), East Asia (`JP,KR,CN,HK,TW`), Oceania (`AU,NZ`).
- **Language Match:** `+10`.
- **Followed Creator:** `+30`.
- **Watch History Affinity (last 30 watched):** Creator max `+14`, keyword overlap max `+11` (recency decay `1 / (1 + ageDays/10)`).
- **Novelty Penalties:** Watched `<24h` = `-18`; watched older = `-6`; already saved = `-8`.
- **Author Diversity Pass:** Sliding window of 10 items; penalize adjacent same creator by `-10` and repeated creator by `seenCount * -4.5`.
- **`related` Mode Weights:** Keyword overlap (`12` each, max `60`) + same category (`+20`) + same creator (`+12`) + geo*0.4 + lang*0.5 + engagement*0.35 + freshness*0.15.

### 7.2 Aggregated Search (`src/lib/searchAggregation.ts`)
- Filter out sensitive queries (emails, URLs, 6+ digit numbers).
- Normalize with NFKC, lowercase, max 80 chars, extract up to 12 unique terms (length ≥ 2).
- Deduplicate Firestore writes per session; use `FieldValue.increment(1)`.
- Community suggestions require `count >= 2`; merge top 4 local recents + top community matches ranked by prefix (`+50`), substring (`+30`), term overlap (`max +45`), popularity (`min(25, log10(count+1)*15)`), freshness (`10 / (1 + ageDays/14)`), and country match (`+10`).

### 7.3 Live Cloudflare Worker Endpoints (`https://buvaki.com`)
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/location/country` | Returns `{ "country": "KE" \| null }` from Cloudflare `cf-ipcountry` |
| `POST` | `/api/translate` | Translates `{ text \| title \| content, targetLanguage, targetCode }` |
| `GET` | `/api/security/cloudflare-status` | Non-secret security readiness status |
| `POST` | `/api/security/verify-turnstile` | Verifies Turnstile human-check token |

*(Skip `/api/media/offline-proxy` on Android — Media3 downloads directly from Firebase Storage with zero CORS issues.)*

---

## 8. Recommended Android Project Setup & Dependencies

- **Language / Min SDK:** Kotlin 2.x, `minSdk = 24`, `targetSdk = 35`
- **UI:** Jetpack Compose + Material 3 + Navigation Compose + Coil (`coil-compose` for thumbnails/avatars)
- **DI & State:** Hilt + Coroutines / `StateFlow` + MVVM (`data` / `domain` / `ui`)
- **Networking:** Retrofit + OkHttp + Kotlinx Serialization (for `buvaki.com/api/*`)
- **Local Persistence:** Jetpack DataStore (autoplay, language, country cache, spider stats, 29-day check-in) + Room (watch history + offline download metadata)
- **Firebase BoM:** `firebase-auth`, `firebase-firestore`, `firebase-storage`, `firebase-messaging` (FCM push notifications)
- **Auth:** `androidx.credentials:credentials` + `googleid` (Google Sign-In via Credential Manager)
- **Video & Offline:** `androidx.media3:media3-exoplayer`, `media3-ui`, `media3-session`, `media3-database` (DownloadService + SimpleCache in `context.filesDir`)

### Suggested Module/Package Layout
```text
app/src/main/java/com/buvaki/app/
├── data/
│   ├── firebase/      # Named Firestore DB provider, Storage uploader, Auth repo
│   ├── api/           # Retrofit client for buvaki.com/api/location/country & translate
│   ├── local/         # Room (history, offline meta), DataStore (prefs, spider stats)
│   └── offline/       # Media3 DownloadService, 29-day lease verifier
├── domain/
│   ├── model/         # UserProfile, PostItem, CommentItem, NotificationItem
│   └── ranking/       # Exact port of src/lib/ranking.ts & searchAggregation.ts
└── ui/
    ├── theme/         # Brand colors (#FF235A, #0F0F0F, #FFFFFF), Roboto, Ubuntu
    ├── components/    # BuvakiLogo vector, VideoCard, BejieText, BejiePicker, OfflinePill
    ├── home/          # HomeScreen + Feed tabs
    ├── watch/         # WatchScreen + Media3 Player + UpNext overlay + Comments
    ├── downloads/     # DownloadsScreen + 29-day renewal banner
    ├── create/        # CreateScreen + Photo Picker + Auto-thumbnails
    ├── profile/       # ProfileScreen + History + EditProfile + Account Deletion
    ├── notifications/ # NotificationsSheet
    ├── offline/       # OfflineSpiderGame (Compose Canvas, 8-legged spider)
    └── legal/         # About, Contact, Privacy, Terms
```

---

## 9. Play Store & Domain Checklist
1. **Android App Links:** Add `https://buvaki.com/.well-known/assetlinks.json` (in the web repo's `public/` folder) containing `com.buvaki.app` and your release SHA-256 fingerprint so `/watch/*` and `/profile/*` links open directly in the app.
2. **In-App Account Deletion:** Required by Google Play for apps with accounts. Delete user doc, authored content/storage files (or anonymize per policy), and call `FirebaseAuth.currentUser?.delete()`.
3. **Content Reporting:** Add a `Report video / user` action writing to a `reports` collection (admin-readable only) — required for UGC video platforms.
4. **Adaptive Icon:** Use `public/pwa-maskable-512x512.png` (or the vector logo on `#FFFFFF` background).
5. **Keystore Security:** Store the upload keystore outside Git; enroll in **Google Play App Signing**.
6. **Closed Testing:** New personal Play Console accounts require **12 testers opted in for 14 continuous days** before production release.
7. **Future Upgrade:** Add server-side HLS transcoding (Cloudflare Stream or FFmpeg pipeline) once mobile traffic grows so Media3 can do adaptive bitrate streaming instead of raw MP4s.

---

## 10. Copy-Paste Starter Prompt for Antigravity

> Build the native Android app for **Buvaki** (`com.buvaki.app`) in **Kotlin + Jetpack Compose + Material 3 + Hilt + Media3 (ExoPlayer)** using the **Hybrid architecture** in this report.
> Connect to the existing Firebase project **`pistabish`** with **named Firestore database ID `ai-studio-buvaki-dea4d151-0e4e-49e3-9810-c403ad1c9072`** and Storage bucket **`pistabish.firebasestorage.app`**, using Credential Manager for Google Sign-In.
> Implement the light minimalist UI (`#FFFFFF` bg, `#0F0F0F` ink, `#FF235A` brand accent, Roboto + Ubuntu wordmark), exact port of `rankPosts` (`For you` / `Latest` / `Near You^CC` / `Related`), `searchQueries` aggregation, Bejies inline stickers (75 PNGs from `public/bejies/`), Media3 watch page with 10s Up Next autoplay countdown, **app-private Media3 offline downloads inside `context.filesDir` with the 29-day online check-in lease**, Profile (with History, Downloads, Saved, Following, and Account Deletion), Create/Upload video (auto-frame thumbnails, max 300 MB), real-time Notifications, and the minimalist **8-legged monochrome pixel Offline Spider Runner** shown when offline. Use `https://buvaki.com/api/location/country` and `POST /api/translate` only for geo-country and translation—do not use legacy `/api/v1/*` routes.
