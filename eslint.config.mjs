// G2: lint de api/ e web/. Rodado por `npm run gates` (scripts/gates.mjs).
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'kit-gates/**', 'blackbox/**'] },
  {
    // Comentários eslint-disable não têm efeito e diretivas sobrando viram erro: violação se corrige, não se esconde.
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
  },
  {
    files: ['api/**/*.{ts,mts,cts,js,mjs,cjs}', 'web/**/*.{ts,tsx,mts,js,jsx,mjs}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'all', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': true, 'ts-check': false },
      ],
    },
  },
  { files: ['api/**'], languageOptions: { globals: globals.node } },
  { files: ['web/**'], languageOptions: { globals: globals.browser } },
  { files: ['web/vite.config.ts'], languageOptions: { globals: globals.node } },
)
