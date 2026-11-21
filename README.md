# React + TypeScript + Vite

## DrumLab mapping profile files

In **Drum Mapping**, choose **Export Profile** to download the active profile as JSON. Use **Import Profile** to preview a local `.json` file of up to 1 MiB. **Confirm Import** saves an editable copy with a fresh ID. Select it from **Active profile** to use it.

Version 1 uses the same mapping fields as a stored DrumLab profile.

```json
{
  "version": 1,
  "name": "Practice kit",
  "entries": [
    { "note": 36, "instrument": "Kick", "articulation": null },
    { "note": 38, "instrument": "Snare", "articulation": "Head" }
  ]
}
```

- Each integer MIDI note from 0 through 127 can appear once. Several notes can share the same supported instrument and articulation. Use `null` for an instrument with no articulation. Assignments apply across channels.
- The file contains a single profile. Export omits its local ID. Import also accepts a version 1 profile object with an `id` and assigns a new local one.
- Name collisions are matched case-insensitively, including the built-in preset name. The preview shows the next available name, such as `Practice kit (2)`.
- Unsupported versions or invalid entries stop the import. A future schema migration can validate an older version and convert it explicitly before saving. Exporting and reimporting the TD-07 preset creates an editable copy.

## Vite template

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
