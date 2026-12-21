# Git과 Plastic SCM용 가로 브랜치 그래프

[English](README.md)

VS Code에서 브랜치가 갈라진 지점부터 다시 병합된 지점까지 한눈에 볼 수 있습니다. 브랜치마다 한 줄을 사용하며, 오른쪽으로 갈수록 최신 변경이 표시됩니다.

![main에서 네 브랜치가 갈라졌다가 다시 병합되는 Plastic SCM 가로 그래프](docs/images/branch-graph.png)

*[Plastic SCM 확장 소스](https://github.com/youngwoocho02/vscode-plastic-scm/blob/master/README.ko.md)를 사용한 예시 작업 공간입니다. 파란 선은 분기, 초록 선은 병합을 나타냅니다.*

## 설치

1. [최신 VSIX 파일 다운로드](https://github.com/youngwoocho02/vscode-horizontal-branch-graph/releases/latest/download/horizontal-branch-graph.vsix)를 선택합니다.
2. VS Code 1.86 이상에서 명령 팔레트를 엽니다. Windows와 Linux에서는 `Ctrl+Shift+P`, macOS에서는 `Cmd+Shift+P`를 누릅니다.
3. **Extensions: Install from VSIX…**를 실행하고 내려받은 `horizontal-branch-graph.vsix`를 선택합니다.

## 그래프 열기

**소스 제어**에서 브랜치 아이콘을 선택하거나 명령 팔레트에서 **Open Horizontal Branch Graph**를 실행합니다.

- **Git**은 VS Code에 내장된 Git 확장만으로 사용할 수 있습니다.
- **Plastic SCM**은 [VS Code용 Plastic SCM](https://github.com/youngwoocho02/vscode-plastic-scm/blob/master/README.ko.md) 0.2.1 이상이 필요합니다.

## 변경 내용 비교하기

Git 커밋이나 Plastic 변경 묶음을 선택하면 오른쪽에 메시지와 변경 파일 목록이 나타납니다. 주황색 테두리는 선택한 판본을, 초록색 테두리는 현재 작업 공간의 판본을 나타냅니다.

![master 브랜치에서 Git 커밋 e8e85762를 선택한 화면. 오른쪽에 커밋 메시지와 Open Changes 버튼, 변경 파일 11개의 목록이 표시됨](docs/images/git-commit.png)

파일을 누르면 이전 판본과 비교할 수 있습니다. 그래프의 점을 두 번 누르거나 **Open Changes**를 선택하면 첫 번째 부모 판본과 비교한 전체 변경 내용이 열립니다. **Details**를 눌러 상세 정보를 숨기면 그래프를 편집기 너비에 맞춰 넓게 볼 수 있습니다.

## 이력 탐색하기

| 작업 | 조작 방법 |
| --- | --- |
| 브랜치 따라가기 | 그래프를 드래그해 이동하고 **+** 또는 **−**로 확대하거나 축소합니다. |
| 현재 작업 위치로 돌아가기 | **Workspace**를 선택합니다. |
| 변경 찾기 | 브랜치 이름, 작성자, 메시지 또는 판본 번호로 검색합니다. **Enter**를 누를 때마다 다음 결과로 이동합니다. |
| 더 오래된 이력 검색하기 | **Load older**를 누르면 한 번에 50개씩 최대 1,000개까지 불러옵니다. 검색은 불러온 이력에만 적용됩니다. |

Git에서는 현재 남아 있는 각 브랜치의 마지막 커밋부터 첫 번째 부모 커밋을 따라가며 행을 구성합니다. 브랜치 이름이 남아 있지 않은 행에는 짧은 커밋 번호가 표시됩니다.
