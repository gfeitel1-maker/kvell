const { jestConfig } = require('@salesforce/sfdx-lwc-jest/config');

module.exports = {
    ...jestConfig,
    // The shared style file is a style-only component; Salesforce resolves it, Jest needs a pointer.
    moduleNameMapper: {
        ...(jestConfig.moduleNameMapper ?? {}),
        '^c/kvellStyles$': '<rootDir>/force-app/main/default/lwc/kvellStyles/kvellStyles.css'
    },
    testMatch: ['**/__tests__/**/*.test.js', '<rootDir>/scripts/**/*.test.js'],
    // Agents' worktrees live under .claude/worktrees; their copies must never run here.
    testPathIgnorePatterns: [...(jestConfig.testPathIgnorePatterns ?? []), '<rootDir>/.claude/'],
    coverageThreshold: {
        global: { branches: 90, functions: 95, lines: 95, statements: 95 }
    }
};
