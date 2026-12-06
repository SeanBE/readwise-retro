# Readwise Retro

This simple application fetches article links from your Readwise Reader inbox and archives them when you open the original article in a new tab.
Powered by a Python service using Bottle and a Typescript React frontend. PRs and issues are welcome!

## Running

Build the image and run it with your [Readwise access token](https://readwise.io/access_token):

```shell
docker build -t readwise-retro .
docker run -d --restart unless-stopped -p 127.0.0.1:3210:8080 \
  --env READWISE_TOKEN=<your token> --name readwise-retro readwise-retro
```

Then open http://localhost:3210. The container reports its health via `docker ps` (backed by `/api/health`).

## Development

```shell
READWISE_TOKEN=<your token> python api.py   # API on :8080
cd frontend && npm install && npm run dev  # Vite dev server, proxies /api to :8080
```

![alt text](docs/preview.png "Readwise Retro UI Preview")
