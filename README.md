# Damas

![Damas: Brazilian checkers. Share a link and play.](docs/assets/hero.png)

Damas is Brazilian checkers for the browser. Play a friend through a link, join an open room, or play the computer, even offline. There is no sign-up. The interface is in Brazilian Portuguese.

**[Play now](https://damas.tallesborges.workers.dev)**

<p align="center">
  <img src="docs/assets/home.png" width="31%" alt="Home page with an open room">
  <img src="docs/assets/match.png" width="31%" alt="Match with a double capture">
  <img src="docs/assets/training.png" width="31%" alt="Training exercise">
</p>

## Quickstart

You need [Bun](https://bun.sh) and Node.js 22.19 or later.

```sh
git clone https://github.com/tallesborges/damas.git
cd damas
bun install
cp .env.example .env
bun run dev
```

Open <http://localhost:8787>. Everything runs on your machine, without a Cloudflare account.

## Features

- Private or listed rooms, with an optional password.
- Reconnection to the same seat and position.
- Three computer levels.
- A school with 31 short lessons and hints.
- Training in six themes that adapts to your results.
- Full rules: flying kings, mandatory capture, and the majority rule.

## Architecture

![Architecture: browser, Cloudflare Worker, and Durable Objects](docs/assets/architecture.svg)

- **Client** (`src/client`): React and TypeScript, built with Vite.
- **Worker** (`src/worker/index.ts`): checks each `/api` request, limits request rates, and routes it.
- **Room** (`src/worker/room.ts`): one Durable Object per room. It holds the players' WebSockets, validates every move, and saves the match in SQLite-backed storage. Unused rooms expire after 30 days.
- **Lobby** (`src/worker/lobby.ts`): one Durable Object with a SQLite table of open rooms, without player names.
- **Rules** (`src/shared/rules.ts`): one engine for the client, the server, and the computer player.
- **Offline** (`src/offline`): after the first visit, a service worker serves the game files. The computer, school, and training run on the device. Rooms need internet.

## Development

- `bun run test`: unit tests.
- `bun run test:online` and `bun run test:browser`: server and browser tests. Keep `bun run dev` open in another terminal.
- `bun run test:offline`: offline tests, with their own server. These and the browser tests need Chrome.
- `bun run build`: type check and production build.
- `bun run deploy`: publishes to your Cloudflare account. Set `VITE_SITE_URL` in `.env` to your address first.

## License

[MIT](LICENSE)
