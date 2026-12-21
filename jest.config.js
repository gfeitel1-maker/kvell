const { jestConfig } = require('@salesforce/sfdx-lwc-jest/config');

module.exports = {
    ...jestConfig,
    // Style files are read without their container queries, which jsdom can't parse (scripts/jestCss.js, SHOW-783).
    transform: { '^.+\\.(js|ts|html)$': require.resolve('@lwc/jest-transformer'), '^.+\\.css$': '<rootDir>/scripts/jestCss.js' },
    // The shared style file is a style-only component; Salesforce resolves it, Jest needs a pointer.
    moduleNameMapper: {
        ...(jestConfig.moduleNameMapper ?? {}),
        '^c/kvellStyles$': '<rootDir>/core/screens/lwc/kvellStyles/kvellStyles.css',
        // The tests' own support (example centers, the in-memory door, the test host, the field
        // driver), by one name from any depth: `import { smallCenter } from 'kvell-test/testCenters'`.
        '^kvell-test/(.*)$': '<rootDir>/core/preview/$1',
        // The one door every part keeps its records through.
        '^kvell-door/(.*)$': '<rootDir>/core/door/$1',
        // The rules as WebAssembly: a browser is given the static resource's address; Node, the rules
        // already compiled (core/engine/wasm/compiled.js), so they answer from the first test.
        '^@salesforce/resourceUrl/kvellRules$': '<rootDir>/core/engine/wasm/compiled.js'
    },
    // Text to bytes and back, as a browser has (jsdom doesn't), for the rules as WebAssembly.
    setupFiles: [...(jestConfig.setupFiles ?? []), '<rootDir>/scripts/jestPage.js'],
    testMatch: ['**/__tests__/**/*.test.js', '<rootDir>/scripts/**/*.test.js', '<rootDir>/salesforce/*.test.js'],
    // Agents' worktrees live under .claude/worktrees; their copies must never run here.
    // The layout tests that lay screens out in Chrome (scripts/wordsFit.test.js, SHOW-174, SHOW-175, and
    // scripts/panelFit.test.js, TEACH-4) run on GitHub only in the screen check's job, with its pinned Chrome
    // (KVELL_CHROME) on its pinned machine; the other jobs, with a Chrome that changes under them, leave them
    // to it. Everywhere else they run.
    testPathIgnorePatterns: [
        ...(jestConfig.testPathIgnorePatterns ?? []),
        '<rootDir>/.claude/',
        ...(process.env.CI && !process.env.KVELL_CHROME ? ['<rootDir>/scripts/wordsFit.test.js', '<rootDir>/scripts/panelFit.test.js'] : [])
    ],
    // CI's shared machines run slowly at times; the 5-second default cut off passing tests there.
    testTimeout: 30000,
    // A worker keeps every file's memory (5.6 GB after five files), which got CI's machine stopped;
    // a fresh worker once it holds 1 GB keeps runs light there and on the shared Mac.
    workerIdleMemoryLimit: '1GB',
    coverageThreshold: {
        global: { branches: 90, functions: 95, lines: 95, statements: 95 }
    }
};
