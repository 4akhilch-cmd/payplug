/**
 * @file ESLint flat config: typescript-eslint strict-type-checked + stylistic,
 * JSDoc enforcement on exports, bans on unsafe DOM/code-execution APIs, and
 * code-quality gates (sonarjs smells, complexity and size limits). Code Quality
 * is a HIGH-impact judging criterion: do not loosen these to make lint pass.
 */
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import jsdoc from 'eslint-plugin-jsdoc';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const MAX_FUNCTION_LINES = 40;

/** Code-quality limits: small, flat, readable units (AGENTS.md "Code quality first"). */
const QUALITY = {
  maxFileLines: 250,
  maxComplexity: 10,
  maxCognitiveComplexity: 12,
  maxDepth: 3,
  maxParams: 4,
  maxNestedCallbacks: 3,
  duplicateStringThreshold: 3,
};

const unsafeDomProperties = ['innerHTML', 'outerHTML'].map((property) => ({
  property,
  message: 'Render untrusted text as JSX children only (AGENTS.md).',
}));

export default defineConfig(
  globalIgnores([
    'dist',
    'coverage',
    'playwright-report',
    'test-results',
    'node_modules',
    'scripts',
  ]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.mjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-properties': [
        'error',
        ...unsafeDomProperties,
        {
          property: 'insertAdjacentHTML',
          message: 'Render untrusted text as JSX children only (AGENTS.md).',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Render untrusted text as JSX children only (AGENTS.md).',
        },
        {
          selector: "CallExpression[callee.property.name='write'][callee.object.name='document']",
          message: 'document.write is not allowed.',
        },
      ],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'api/**/*.ts'],
    plugins: { jsdoc, sonarjs },
    rules: {
      ...sonarjs.configs.recommended.rules,
      'sonarjs/cognitive-complexity': ['error', QUALITY.maxCognitiveComplexity],
      'sonarjs/no-duplicate-string': ['error', { threshold: QUALITY.duplicateStringThreshold }],
      'sonarjs/no-identical-functions': 'error',
      'sonarjs/todo-tag': 'error',
      'max-lines': [
        'error',
        { max: QUALITY.maxFileLines, skipBlankLines: true, skipComments: true },
      ],
      complexity: ['error', QUALITY.maxComplexity],
      'max-depth': ['error', QUALITY.maxDepth],
      'max-params': ['error', QUALITY.maxParams],
      'max-nested-callbacks': ['error', QUALITY.maxNestedCallbacks],
      'no-else-return': ['error', { allowElseIf: false }],
      'no-nested-ternary': 'error',
      'no-param-reassign': 'error',
      'prefer-template': 'error',
      'object-shorthand': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'max-lines-per-function': [
        'error',
        { max: MAX_FUNCTION_LINES, skipBlankLines: true, skipComments: true },
      ],
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: true,
          require: {
            FunctionDeclaration: true,
            ArrowFunctionExpression: true,
            FunctionExpression: true,
            ClassDeclaration: true,
          },
          contexts: [
            'ExportNamedDeclaration > TSTypeAliasDeclaration',
            'ExportNamedDeclaration > TSInterfaceDeclaration',
            'ExportNamedDeclaration > VariableDeclaration',
          ],
        },
      ],
      'jsdoc/check-tag-names': ['error', { definedTags: ['module'] }],
      'jsdoc/no-types': 'error',
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  prettier,
);
