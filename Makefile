.PHONY: check test typecheck lint guard demo bench

guard:
	@if [ -n "$$(git ls-files '*.mp4' '*.avi' '*.mov' '*.mkv')" ]; then \
		echo "ERROR: Media files tracked in git!" >&2; exit 1; \
	fi
	@if [ -n "$$(git ls-files 'STRATEGY_STORYTELLING.md' 'DISPATCH_DUO.md' '.env' '.env.*')" ]; then \
		echo "ERROR: Forbidden internal or secret files tracked in git!" >&2; exit 1; \
	fi
	@if [ -d queries ] && grep -rnE "CYPHER[[:space:]]+5|COMBINE[[:space:]]*\(" queries/ >/dev/null 2>&1; then \
		echo "ERROR: Banned Cypher 5 or COMBINE syntax found in queries/!" >&2; exit 1; \
	fi
	@if grep -rnE "CYPHER[[:space:]]+5|USING[[:space:]]+WRRF" packages/*/src/ >/dev/null 2>&1; then \
		echo "ERROR: Banned Cypher 5 or COMBINE ... USING WRRF found in packages/*/src/!" >&2; exit 1; \
	fi
	@echo "[guard] Repo hygiene and Cypher 25 checks passed."

typecheck:
	npm run typecheck

lint:
	npm run lint

test:
	npm test

check: guard typecheck lint test
	@echo "[check] All offline checks passed."

demo:
	@TARGET="$$( [ -f cartridges/038/scene.rl ] && echo cartridges/038 || echo fixtures/toy-or )"; \
	echo "[demo] Running offline Relate verification & causal queries on $$TARGET (0 API keys)..."; \
	npx tsx packages/compiler/src/cli.ts verify "$$TARGET" --registry registry/mmor-or.yaml; \
	npx tsx packages/compiler/src/cli.ts query "$$TARGET" q0; \
	npx tsx packages/compiler/src/cli.ts query "$$TARGET" q5

bench:
	@TARGET="$$( [ -f cartridges/038/scene.rl ] && echo cartridges/038 || echo fixtures/toy-or )"; \
	echo "[bench] Running benchmark harness on $$TARGET..."; \
	npx tsx bench/src/cli.ts --cartridge "$$TARGET" --questions bench/questions.yaml
