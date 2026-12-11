import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      'out/**',
      'release/**',
      'node_modules/**',
      'backend/**',
      'resources/**',
      '.venv/**',
      '**/.venv/**',
      '.uv-cache/**',
      '**/.uv-cache/**',
      '**/.pytest_cache/**',
      '.pytest-tmp*/**',
      '.pytest-cache*/**',
      '.tmp_pytest/**',
      '**/.test_tmp/**'
    ]
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'off'
    }
  }
)
