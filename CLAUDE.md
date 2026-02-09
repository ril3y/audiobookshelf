# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Development Commands

### Initial Setup
```bash
npm ci                    # Install server dependencies
cd client && npm ci       # Install client dependencies
```

### Development
```bash
# Server (runs on port 3333 by default)
npm run dev               # Start server with nodemon (auto-restart on changes)

# Client with live reload (runs on port 3000, proxies to server at 3333)
cd client && npm run dev

# Build client for production (generates static files to client/dist)
cd client && npm run generate
```

### Testing
```bash
npm test                  # Run server tests (mocha)
npm run coverage          # Run tests with coverage (nyc)

# Client component tests (Cypress)
cd client && npm test                 # Headless Chrome
cd client && npm run test-visually    # Interactive Cypress UI
```

### Building Binaries
```bash
npm run build-win         # Windows executable (uses pkg)
npm run build-linux       # Linux package
```

### Configuration
Create `dev.js` in project root for local development (see `.devcontainer/dev.js` for example):
```javascript
module.exports.config = {
  Port: 3333,
  ConfigPath: './config',
  MetadataPath: './metadata',
  FFmpegPath: '/path/to/ffmpeg',
  FFProbePath: '/path/to/ffprobe'
}
```

## Architecture Overview

### Server (`/server`)
Express.js backend with Socket.io for real-time communication.

- **Entry point**: `index.js` -> `server/Server.js`
- **Database**: SQLite via Sequelize ORM (`server/Database.js`)
- **Authentication**: Passport.js with JWT tokens (`server/Auth.js`)
- **Real-time**: Socket.io for client updates (`server/SocketAuthority.js`)
- **File watching**: Automatic library scanning on changes (`server/Watcher.js`)

**Key directories:**
- `controllers/` - API endpoint handlers (one per resource: LibraryController, UserController, etc.)
- `models/` - Sequelize models (Book, Podcast, User, LibraryItem, etc.)
- `managers/` - Background task managers (PlaybackSessionManager, PodcastManager, BackupManager, etc.)
- `scanner/` - Library scanning and media file processing (LibraryScanner, BookScanner, AudioFileScanner)
- `routers/` - Express routers (ApiRouter handles `/api/*`, HlsRouter for streaming)
- `migrations/` - Database migrations (auto-run on version changes)

### Client (`/client`)
Nuxt 2 (Vue.js) SPA with Vuex store and TailwindCSS.

- `pages/` - Nuxt route pages
- `components/` - Vue components (auto-imported)
- `store/` - Vuex modules (globals, libraries, user, etc.)
- `plugins/` - Nuxt plugins (axios, i18n, socket.io)
- `players/` - Audio player implementations

### API Routes
- `/api/*` - Main REST API (authenticated)
- `/hls/*` - HLS streaming endpoints
- `/public/*` - Public share endpoints
- `/feed/*` - RSS feed endpoints

### Database Migrations
Located in `server/migrations/`. Named as `v<version>-<description>.js`. Must export `up` and `down` functions. Migrations run automatically on server version change.

## Important Patterns

### Global Variables
The server uses several globals set in `Server.js`:
- `global.ConfigPath` - Config directory path
- `global.MetadataPath` - Metadata directory path
- `global.ServerSettings` - Current server settings object
- `global.RouterBasePath` - Base path for routing (default: `/audiobookshelf`)

### Socket Events
Client-server communication uses Socket.io. SocketAuthority broadcasts events like `user_updated`, `item_updated`, `scan_progress` to connected clients.

### Media Types
Two main media types: Books (audiobooks/ebooks) and Podcasts. Both stored as `LibraryItem` with polymorphic media reference.

## OpenAPI Spec
API documentation in `docs/` directory. Bundle with:
```bash
redocly bundle docs/root.yaml > docs/bundled.yaml
yq -p yaml -o json docs/bundled.yaml > docs/openapi.json
```
