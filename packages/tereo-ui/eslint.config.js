import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import reactHooks from "eslint-plugin-react-hooks";
import importX from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";
import { readdirSync } from "node:fs";
import path from "node:path";
import js from "@eslint/js";

const features = readdirSync(path.join(import.meta.dirname, "src/features"));

// Imports flow one way, shared → features → app (Bulletproof React). A lint
// error here is a design signal: move the code, don't add an exception.
const boundaries = [
  // A feature imports only from itself, never another feature, not even its
  // barrel; what two features need moves to shared code.
  ...features.map((feature) => ({
    target: `./src/features/${feature}`,
    from: "./src/features",
    except: [`./${feature}`],
    message: `Feature "${feature}" may not import another feature; move shared code to components/, hooks/ or lib/, or compose the features in app/.`,
  })),
  // The app composes features through their barrels only.
  {
    target: "./src/app",
    from: "./src/features",
    except: features.map((feature) => `./${feature}/index.ts`),
    message:
      "The app imports a feature only through its barrel (@/features/<name>).",
  },
  {
    target: "./src/features",
    from: "./src/app",
    message: "Features never import from the app.",
  },
  {
    target: [
      "./src/components",
      "./src/hooks",
      "./src/lib",
      "./src/utils",
      "./src/testing",
    ],
    from: ["./src/features", "./src/app"],
    message: "Shared code never imports from features or the app.",
  },
];

export default tseslint.config(
  { ignores: ["dist/", "node_modules/", "coverage/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "import-x": importX, "react-hooks": reactHooks },
    settings: {
      "import-x/resolver-next": [
        createTypeScriptImportResolver({ project: "./tsconfig.json" }),
      ],
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "import-x/no-restricted-paths": ["error", { zones: boundaries }],
      // Vite resolves `@/…` without extensions; relative imports stay inside a folder.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^\\.\\./",
              message: "Import from another folder through `@/`.",
            },
            {
              regex: "\\.(js|jsx|ts|tsx)$",
              message: "Imports carry no extension in the UI.",
            },
            {
              group: ["react-router-dom"],
              message: "Import from react-router (v7).",
            },
          ],
        },
      ],
      // Styles go in a stylesheet with a class, colours from kosmeo-ui's tokens.
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='style']",
          message:
            "No inline styles: give the element a class and a rule in its stylesheet.",
        },
      ],
    },
  },
  {
    files: ["public/**/*.js"],
    languageOptions: { sourceType: "script" },
  }
);
