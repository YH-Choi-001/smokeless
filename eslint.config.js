import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Core packages must stay headless and renderer-agnostic (CLAUDE.md §2, principle 2).
    files: ['packages/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'three',
                'three/*',
                'react',
                'react-dom',
                'react/*',
                '@react-three/*',
                'zustand',
              ],
              message: 'Core packages must not import rendering/UI libraries (CLAUDE.md §2).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // The sim worker updates the app store several times a second: a component that
      // subscribes to all of it re-renders on every update (it once froze the dev build).
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='useAppStore'][arguments.length=0]",
          message:
            'Select only what the component shows: useAppStore((s) => s.field). Use useAppStore.getState() for actions.',
        },
      ],
    },
  },
  {
    files: ['*.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
);
