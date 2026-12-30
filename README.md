# Horizontal Branch Graph for Git & Plastic SCM

[한국어](README.ko.md)

Follow a branch from its first commit to its merge without leaving VS Code. Time runs left to right. Branches share a row when the spans between their first and last visible commits do not overlap.

![Two Git revisions selected with 12 changed files in the comparison panel](docs/images/branch-graph.png)

*Example repository using the [Plastic SCM extension’s source](https://github.com/youngwoocho02/vscode-plastic-scm). Blue lines show branches and green lines show merges.*

## Install

1. [Download the latest VSIX](https://github.com/youngwoocho02/vscode-horizontal-branch-graph/releases/latest/download/horizontal-branch-graph.vsix).
2. In VS Code 1.86 or later, open the Command Palette (`Ctrl+Shift+P` on Windows and Linux, `Cmd+Shift+P` on macOS).
3. Run **Extensions: Install from VSIX…** and select `horizontal-branch-graph.vsix`.

## Open the graph

Select the branch icon in **Source Control** or run **Open Horizontal Branch Graph** from the Command Palette.

- **Git** uses VS Code’s built-in Git extension. It works independently of Plastic SCM.
- **Plastic SCM** uses [Plastic SCM for VS Code](https://github.com/youngwoocho02/vscode-plastic-scm) 0.2.1 or later.

## Compare two revisions

1. Click a starting point, then **Shift-click** another revision. Purple marks the base, amber marks the selection and green stays on the workspace revision.
2. **Swap** reverses the comparison. **From fork** starts at the common ancestor. **Working files** compares a single revision with the workspace, including staged and tracked Git changes.
3. Choose **View All Changes** in the top toolbar to scroll through every diff in one tab. The count includes all files in the selected commit or range, even when the file list is filtered. Click a file to inspect just that diff. Images appear side by side, and an added or deleted image opens on its own. **Clear** or `Esc` returns to a single revision.

Select one revision to compare it with its first parent. At a merge, use the parent menu to change the baseline. Double-click a revision to open all its changes.

![Commit e8e85762 with 11 changed files in the review panel](docs/images/git-commit.png)

In **Changed Files**, filter by path or change status. Toggle **Tree** and **List** to group files by folder or show a flat list. Git text files include added and deleted line counts. Hover over a file to copy its relative path or open its history.

## Find changes

- Right-click a file in Explorer and choose **Show File History in Horizontal Branch Graph**, or enter `file:src/graph.ts` and press `Enter`. Choose **All history** to return.
- Press `Ctrl+F` and type part of a commit message, a Git hash prefix or a Plastic number. Search automatically includes older history within the current file and branch filters. In Plastic, `120` puts the exact changeset first and also finds text matches. Use `cs:120` for the changeset alone.
- Click a result or press `Enter` to jump to the revision and see its changed files. Press `Enter` again for the next match, **More matches** to expand the list, or `Esc` to stop searching. **Load older** still expands the graph manually by 50 revisions.
- Combine words, quote a phrase, or add filters such as `author:alex branch:main`, `merge:true`, `after:2026-01-01` and `before:2026-03-01`.
- Click the name above a branch to highlight its connections, or hover for the full path. In **Branches**, star a branch to give it a dedicated row at the top. **Current** isolates the workspace branch. **Related** includes branches connected directly to the selected branch.

## Navigate the graph

| Goal | Control |
| --- | --- |
| Move around | Drag the graph or click the minimap. |
| Zoom | Use **+**, **−** or `Ctrl` with the mouse wheel. **Fit** scales the loaded history. Double-click it to reset the zoom. |
| Move between revisions | Left and right follow the same branch. Up and down select the nearest revision on the adjacent row. The **←** button returns to the previous selection. |
| Return to the workspace | Choose **Workspace** or press `Home`. |
| Resize the panel | Drag its edge or toggle **Details**. |

## Work with branches

Select a revision and choose **Switch to…** in the top toolbar to move the workspace there. The list offers:

- branches that end at the revision
- the revision itself, which leaves Git on a detached HEAD
- the latest revision of its branch, or of every Git branch that contains the commit

A Git branch that only exists on a remote becomes a new local branch. If a local branch of the same name exists, the list offers that one.

Switching never discards local changes. Git carries them over and stops if the switch would overwrite one of them. Plastic SCM stops while tracked files have pending changes, and renames an unversioned file with `.private.0` when an incoming file needs its name. When a switch stops, a dialog lists the files in the way.

Open **Branch actions** to create a branch at the selection, or select another local branch tip to merge it into the current branch. Check the repository and target in the confirmation dialog. Plastic branch names use full paths such as `/main/task`. Plastic merges leave changes in the workspace for a separate check-in.

Git assigns commits to branches by following first parents from existing branch tips. A short commit ID can identify a segment without a surviving branch name.
