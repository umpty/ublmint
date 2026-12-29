.PHONY: official gate-official

official:
	npx --no -- tsc -p official/tsconfig.json
	node official/run.ts $(or $(COUNT),400) $(or $(SEED),1)

gate-official:
	@command -v docker > /dev/null || { echo "make test needs Docker: it runs the official rule files over what the page makes. See CONTRIBUTING.md." >&2; exit 1; }
	$(MAKE) official COUNT=150 SEED=$(or $(SEED),7)

test: gate-official
