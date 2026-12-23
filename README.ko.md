# Git과 Plastic SCM용 가로 브랜치 그래프

[English](README.md)

VS Code에서 브랜치가 갈라진 지점부터 다시 병합된 지점까지 한눈에 볼 수 있습니다. 브랜치마다 한 줄을 사용하며, 오른쪽으로 갈수록 최신 변경이 표시됩니다.

![Git 브랜치 그래프에서 두 판본을 선택하고 변경 파일 12개를 비교하는 화면](docs/images/branch-graph.png)

*[Plastic SCM 확장 소스](https://github.com/youngwoocho02/vscode-plastic-scm)를 사용한 예시 저장소입니다. 파란 선은 분기, 초록 선은 병합을 나타냅니다.*

## 설치

1. [최신 VSIX 파일 다운로드](https://github.com/youngwoocho02/vscode-horizontal-branch-graph/releases/latest/download/horizontal-branch-graph.vsix)를 선택합니다.
2. VS Code 1.86 이상에서 명령 팔레트를 엽니다. Windows와 Linux에서는 `Ctrl+Shift+P`, macOS에서는 `Cmd+Shift+P`를 누릅니다.
3. **Extensions: Install from VSIX…**를 실행하고 내려받은 `horizontal-branch-graph.vsix`를 선택합니다.

## 그래프 열기

**소스 제어**에서 브랜치 아이콘을 선택하거나 명령 팔레트에서 **Open Horizontal Branch Graph**를 실행합니다.

- **Git**은 VS Code에 내장된 Git 확장만으로 사용할 수 있습니다.
- **Plastic SCM**은 [VS Code용 Plastic SCM](https://github.com/youngwoocho02/vscode-plastic-scm/blob/master/README.ko.md) 0.2.1 이상이 필요합니다.

## 두 판본 비교하기

1. 기준점을 클릭하고 `Shift`를 누른 채 다른 점을 클릭합니다. 보라색이 기준, 주황색이 비교 대상입니다. 초록색은 현재 작업 위치에 남습니다.
2. **Swap**으로 방향을 바꾸거나 **From fork**로 두 판본의 공통 조상부터 비교합니다. **Working files**는 선택한 판본과 현재 작업 파일을 비교합니다. Git에서는 추적 중인 파일과 스테이징한 파일을 포함합니다.
3. 상단 **View All Changes**를 누르면 선택한 커밋이나 두 판본 사이의 변경 내용을 한 탭에서 스크롤하며 볼 수 있습니다. 파일 목록을 필터링해도 버튼에는 전체 파일 수가 표시되고 모든 변경이 열립니다. 파일 하나만 보려면 목록에서 해당 파일을 클릭합니다. **Clear**나 `Esc`로 한 판본 검토로 돌아갑니다.

한 점만 선택하면 첫 번째 부모와 비교합니다. 병합 지점에서는 부모 목록에서 비교 기준을 바꿀 수 있습니다. 그래프의 점을 두 번 누르면 바로 전체 비교가 열립니다.

![커밋 e8e85762와 변경 파일 11개를 표시한 화면](docs/images/git-commit.png)

**Changed Files**에서 경로와 변경 상태로 파일을 좁히고 **Tree**와 **List**로 폴더 보기와 목록 보기를 전환합니다. Git 텍스트 파일에는 추가·삭제 줄 수도 표시됩니다. 파일에 마우스를 올리면 상대 경로 복사와 파일 이력 버튼이 나타납니다.

## 필요한 이력 찾기

- 탐색기에서 파일을 우클릭하고 **Show File History in Horizontal Branch Graph**를 선택합니다. 검색창에 `file:src/graph.ts`를 입력하고 `Enter`를 눌러도 됩니다. **All history**로 전체 이력에 돌아갑니다.
- 검색창에서 `author:alex branch:main`, `merge:true`, `after:2026-01-01`, `before:2026-03-01`, `cs:120` 등을 사용합니다. 검색 대상은 현재 표시한 브랜치의 불러온 판본입니다. **Load older**로 50개씩 추가하고 `Enter`로 결과를 순회합니다.
- 브랜치 이름을 클릭해 연결선을 강조합니다. **Branches**에서 별표로 상단에 고정하고 표시할 브랜치를 고릅니다. **Current**는 작업 브랜치, **Related**는 선택한 브랜치와 직접 연결된 브랜치를 함께 표시합니다.

## 화면 조작

| 작업 | 조작 방법 |
| --- | --- |
| 그래프 이동 | 드래그하거나 하단 미니맵을 클릭합니다. |
| 확대·축소 | **+**, **−** 또는 `Ctrl`과 마우스 휠을 사용합니다. **Fit**은 불러온 이력에 맞춰 축소하며 두 번 누르면 기본 배율로 돌아갑니다. |
| 판본 이동 | 좌우 방향키로 같은 행, 위아래 방향키로 다른 행을 탐색합니다. **←**로 이전 선택에 돌아갑니다. |
| 작업 위치 복귀 | **Workspace** 또는 `Home`을 누릅니다. |
| 상세 패널 조절 | 경계선을 드래그하거나 **Details**로 패널을 숨깁니다. |

## 브랜치 작업

**Branch actions**에서 선택 지점에 새 브랜치를 만들 수 있습니다. 다른 로컬 브랜치의 끝을 선택하면 전환과 현재 브랜치로 병합도 가능합니다. 확인 창에서 저장소와 대상을 확인합니다. Plastic 브랜치 이름은 `/main/task`처럼 전체 경로로 입력합니다. Plastic 병합 결과는 작업 공간에 남으며 체크인은 별도입니다.

Git 행은 현재 브랜치 끝에서 첫 번째 부모를 따라 구성됩니다. 이름이 남아 있지 않은 구간에는 짧은 커밋 번호가 표시될 수 있습니다.
