// 예시 강의: 운영체제 7회차 "I/O 시스템과 DMA" (58분 24초). 화면 시안의 예시 노트와 같은 내용이다.
export const duration = 3504;

export const sections = [
  {
    start: 0,
    end: 461,
    title: "강의 소개와 I/O 시스템 개요",
    short: "I/O 개요",
    body: "입출력 시스템은 컴퓨터가 외부 장치와 데이터를 주고받는 하드웨어와 소프트웨어 전체를 말한다. 운영체제는 장치 드라이버로 서로 다른 장치에 같은 방식으로 접근하게 해 준다.",
    points: ["CPU, 메인 메모리, 장치 컨트롤러는 시스템 버스를 함께 쓴다", "장치와 실제로 통신하는 쪽은 CPU가 아니라 컨트롤러"],
    slides: [{ page: 1, at: 2 }, { page: 2, at: 214 }],
  },
  {
    start: 461,
    end: 1100,
    title: "컨트롤러와 레지스터",
    short: "레지스터",
    body: "장치 컨트롤러는 상태·제어·데이터 레지스터를 가진다. CPU는 상태를 읽고, 제어 레지스터에 명령을 쓰고, 데이터 레지스터로 값을 넘긴다.",
    points: ["메모리 매핑 I/O: 장치 레지스터에 메모리 주소를 붙여 일반 읽기·쓰기 명령으로 접근", "포트 I/O는 전용 명령(in, out)을 쓴다"],
    slides: [{ page: 6, at: 461 }],
  },
  {
    start: 1100,
    end: 1756,
    title: "폴링과 인터럽트",
    short: "폴링·인터럽트",
    body: "폴링은 CPU가 장치 상태를 계속 확인하는 방식이고, 인터럽트는 일이 끝난 장치가 CPU에 먼저 알리는 방식이다. 인터럽트를 쓰면 기다리는 동안 CPU가 다른 일을 한다.",
    points: ["짧고 예측 가능한 대기에는 폴링이 단순하다", "끝나는 시점을 모르는 작업에는 인터럽트가 유리하다"],
    slides: [{ page: 12, at: 1100 }],
  },
  {
    start: 1756,
    end: 2448,
    title: "인터럽트 처리 과정",
    short: "인터럽트 처리",
    body: "CPU는 현재 상태를 저장하고 인터럽트 벡터에서 핸들러를 찾아 실행한다. 처리가 끝나면 저장한 상태를 되살려 하던 일로 돌아간다.",
    points: ["여러 인터럽트가 겹치면 장치 우선순위에 따라 처리 순서가 정해진다", "마스크 가능 / 불가능 인터럽트의 차이"],
    slides: [{ page: 17, at: 1756 }],
  },
  {
    start: 2448,
    end: 2714,
    title: "DMA와 I/O MMU",
    short: "DMA",
    body: "DMA 컨트롤러는 장치와 메모리 사이에서 데이터 블록을 직접 옮긴다. CPU는 시작 주소와 크기만 정하고, 전송이 끝나면 인터럽트로 알림을 받는다.",
    points: ["I/O MMU는 장치가 쓰는 주소를 바꿔 장치별로 접근할 메모리를 제한한다"],
    slides: [{ page: 23, at: 2448 }],
  },
  {
    start: 2714,
    end: duration,
    title: "정리 및 질의응답",
    short: "정리",
    body: "폴링은 단순한 장치, 인터럽트는 비동기 작업, DMA는 큰 데이터 전송에 맞다. 실제 시스템은 셋을 함께 쓴다.",
    points: ["디스크에서 큰 파일을 읽을 때: DMA가 옮기고 인터럽트로 끝을 알린다"],
    slides: [],
  },
];

export const slideTitles: Record<number, string> = {
  1: "I/O Systems",
  2: "I/O System Structure",
  6: "Controller Registers",
  12: "Polling & Interrupts",
  17: "Interrupt Handling",
  23: "Direct Memory Access",
};

// 구간마다 색 묶음. 표지 시리즈처럼 구간(권)마다 색이 다르다.
export const sectionColors = [
  ["#7c3aed", "#a78bfa"],
  ["#e5195e", "#ff4f3a"],
  ["#f7931e", "#ffc20e"],
  ["#1f5bd8", "#16306b"],
  ["#8cc63f", "#2fa66b"],
  ["#ff4f3a", "#f7931e"],
];

export function ts(sec: number, long = false) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return long || h ? `${String(h).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}
