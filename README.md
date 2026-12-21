# Horizontal Branch Graph for Git & Plastic SCM

[한국어](README.ko.md)

Follow a branch from its first commit to its merge without leaving VS Code. Time runs left to right, with a separate row for each branch.

![Four branches split from main and merge back into it in a Plastic SCM example workspace](docs/images/branch-graph.png)

*An example Plastic workspace using the [Plastic SCM extension’s source](https://github.com/youngwoocho02/vscode-plastic-scm). Blue lines show where work branched off. Green lines show where it merged back.*

## Install

1. [Download the latest VSIX](https://github.com/youngwoocho02/vscode-horizontal-branch-graph/releases/latest/download/horizontal-branch-graph.vsix).
2. In VS Code 1.86 or later, open the Command Palette (`Ctrl+Shift+P` on Windows and Linux, `Cmd+Shift+P` on macOS).
3. Run **Extensions: Install from VSIX…** and select `horizontal-branch-graph.vsix`.

## Open the graph

Select the branch icon in **Source Control** or run **Open Horizontal Branch Graph** from the Command Palette.

- **Git** uses VS Code’s built-in Git extension. It works independently of Plastic SCM.
- **Plastic SCM** uses [Plastic SCM for VS Code](https://github.com/youngwoocho02/vscode-plastic-scm) 0.2.1 or later.

## Inspect a change

Select a commit or changeset to see its message and changed files. The amber ring marks your selection. The green ring stays on the workspace revision.

![Git commit e8e85762 selected on master with its message, Open Changes button and list of 11 changed files](docs/images/git-commit.png)

Click a file to compare it with its previous version. Double-click a revision or choose **Open Changes** to review all changes against its first parent. Toggle **Details** to give the graph the full editor width.

## Navigate history

| Goal | Control |
| --- | --- |
| Follow a branch | Drag to pan and use **+** or **−** to zoom. |
| Return to the current revision | Select **Workspace**. |
| Find a change | Search by branch, author, message or revision ID. Press **Enter** to cycle through matches. |
| Search further back | **Load older** adds 50 revisions at a time, up to 1,000. Search covers loaded revisions only. |

Git rows follow first parents from existing branch tips. When no branch name survives, the graph labels the row with a short commit ID.
