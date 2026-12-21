# Horizontal Branch Graph for Git & Plastic SCM

Run **Open Horizontal Branch Graph** from the Command Palette or select the branch button in Source Control. The viewer works with VS Code's built-in Git extension or [Plastic SCM](https://github.com/youngwoocho02/vscode-plastic-scm) 0.2.1 and later.

Run `npm ci` and `npm run package` to build `dist/horizontal-branch-graph.vsix`. Install it using **Extensions: Install from VSIX**.

Drag to pan and use + and − to zoom. Blue lines show branches and green lines show merges. The green ring marks the workspace. Select a revision for details, click a file to compare it, or double-click a revision for all changes against its first parent.

Search covers loaded revisions. Press Enter to move between matches. Load older adds 50 revisions at a time up to 1,000. Git lanes follow first parents from current branch tips. A short commit ID identifies a lane without a surviving branch name.
