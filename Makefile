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
	@echo "Demo runner placeholder (wired in Track 1/2)."

bench:
	@echo "Benchmark runner placeholder (wired in T1.7)."
