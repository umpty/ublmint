.PHONY: official

official:
	npx --no -- tsc -p official/tsconfig.json
	node official/run.ts $(or $(COUNT),400) $(or $(SEED),1)
