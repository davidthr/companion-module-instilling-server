# Innstilling Server for Bitfocus Companion

Control focus OSC permission, show lock and focus checklists over authenticated HTTPS. See [setup and operating notes](companion/HELP.md) before enabling output.

The connection ID remains `instilling-server` for compatibility with existing installations.

## Development

Use Node.js 22. Run `npm ci`, `npm test` and `npm run build` to produce a module archive.

Integration tests change server state. Only use an isolated disposable fixture without a connected console. Set INNSTILLING_TEST_SERVER=disposable and supply url, key and pin through the environment for that fixture.

## License

MIT applies to this Companion module only. The Innstilling server and mobile app are separate proprietary products.
