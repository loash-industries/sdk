// ESLint flat config (ESLint 10). Ported from the old .eslintrc.cjs: the
// typescript-eslint recommended rules plus type-aware no-floating-promises,
// with Prettier owning formatting (eslint-config-prettier last).
import prettier from 'eslint-config-prettier/flat'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      'coverage/**',
      'commitlint.config.js',
      // The MCP server lints itself with packages/mcp/eslint.config.js.
      'packages/mcp/**',
    ],
  },
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommended],
    languageOptions: {
      parserOptions: {
        project: 'tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'error',
      // Allow underscore-prefixed args/vars as intentional placeholders (scaffold stubs).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  prettier,
)
