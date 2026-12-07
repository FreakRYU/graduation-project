// 실제로 생성된 노트 (lecture-note-backend/samples/swsec_1019_note.md, 소프트웨어 보안 53분 47초 녹음).
// 구간 제목과 시각은 원문 그대로(제목의 '어패킹' 오타만 고침), 요점은 원문 문장을 줄여 옮겼다. 공개 페이지라 끝의 시험 안내는 뺐다.
export const realDuration = 3132;

export const realSections = [
  {
    start: 0,
    end: 1526,
    title: "GDB 실습 환경 및 CMP·점프 명령어 분석",
    short: "GDB·점프",
    points: [
      "disas main으로 메인 함수를 디스어셈블",
      "CMP가 두 값을 비교해 제로 플래그를 켜고 끔",
      "점프 명령은 그 플래그를 보고 분기",
    ],
  },
  {
    start: 1526,
    end: 1785,
    title: "바이트 단위 문자열 비교 및 검증 실습",
    short: "문자열 비교",
    points: ["AL로 첫 글자를 꺼내 기준값과 비교", "통과하면 주소에 1을 더해 다음 글자로", "한 글자라도 다르면 에필로그로 종료"],
  },
  {
    start: 1785,
    end: 2133,
    title: "ptrace 기반 안티 디버깅 기법과 대응",
    short: "안티 디버깅",
    points: ["한 프로세스의 추적자는 단 하나", "GDB가 먼저 붙으면 프로그램의 ptrace 호출이 -1", "-1을 보고 디버거를 감지해 바로 종료"],
  },
  {
    start: 2133,
    end: 2934,
    title: "UPX 패킹과 바이너리 언패킹 원리 실습",
    short: "UPX 패킹",
    points: ["패킹하면 실행 전에는 심벌을 볼 수 없음", "언패커가 돈 뒤 복원된 메모리를 덤프", "100만 바이트 파일이 약 40만 바이트로"],
  },
  {
    start: 2934,
    end: 3132,
    title: "커스텀 패커와 메모리 덤프를 통한 언패킹 분석",
    short: "커스텀 패커",
    points: ["XOR로 코드를 복호화하는 루틴", "OEP로 가는 점프 직전에 브레이크포인트", "OEP에서 메모리를 덤프해 PE 헤더 복원"],
  },
];
