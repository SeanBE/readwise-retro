IMAGE ?= readwise-retro
CONTAINER ?= readwise-retro
PORT ?= 3210
ENV_FILE ?= .env

.PHONY: help build run stop deploy logs status

help: ## List available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-8s %s\n", $$1, $$2}'

build: ## Build the Docker image
	docker build -t $(IMAGE) .

run: ## Start the container (restarts automatically unless stopped)
	@test -f $(ENV_FILE) || { echo "$(ENV_FILE) not found; create it with READWISE_TOKEN=..."; exit 1; }
	docker run -d --name $(CONTAINER) --restart unless-stopped \
		-p 127.0.0.1:$(PORT):8080 --env-file $(ENV_FILE) $(IMAGE)

stop: ## Stop and remove the container
	docker rm -f $(CONTAINER) 2>/dev/null || true

deploy: build stop run ## Rebuild the image and replace the running container

logs: ## Follow container logs
	docker logs -f $(CONTAINER)

status: ## Show container status and health
	@docker ps -a --filter name=^$(CONTAINER)$$ --format '{{.Names}}  {{.Status}}  {{.Ports}}'
