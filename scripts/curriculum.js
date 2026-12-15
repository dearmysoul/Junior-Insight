/**
 * curriculum.js — 요일제 교과 편성 + 성취기준 (2022 개정 교육과정)
 *
 * 온보딩 순서: 비문학 → 사회 → 과학 (합의됨).
 * 아직 온보딩 안 된 교과는 active:false → 뉴스로 폴백(성취기준 코드 날조 방지).
 * 학년: 중1~3 통합, 난이도 중상(3).
 */

// 요일(0=일~6=토) → 교과. 주말(토·일)은 일반상식(신화·종교·예술·금융·철학).
export const SUBJECT_BY_WEEKDAY = {
    1: '국어 · 비문학',
    2: '과학',
    3: '역사',
    4: '국어 · 문학',
    5: '사회',
    6: '일반상식',   // 토
    0: '일반상식',   // 일
};

export const CURRICULUM = {
    '국어 · 비문학': {
        active: true,                 // ✅ 온보딩 완료 (시작 교과)
        difficulty: 3,                // 중상
        topicCategory: 'Tech & Economy',
        // 꼭 알아야 할 기본 상식. 위에서부터 하나씩 나가고, 다 쓰면 가장 오래된 것부터 복습한다.
        items: [
            { topic: '인플레이션', points: '물가가 전반적으로 오르면 같은 돈으로 살 수 있는 것이 줄어든다' },
            { topic: '유엔(국제 연합)', points: '2차 세계 대전 뒤 세워진 이유, 안전 보장 이사회와 거부권' },
            { topic: '세금', points: '왜 내는가, 직접세와 간접세, 어디에 쓰이는가' },
            { topic: '저출산과 고령화', points: '합계 출산율의 뜻, 왜 문제가 되는가' },
            { topic: '가짜 뉴스와 사실 확인', points: '출처 확인하는 법, 사실과 의견 구분' },
            { topic: '환율', points: '달러 값이 오르면 누가 웃고 누가 우는가' },
            { topic: '인공지능', points: '학습한다는 말의 뜻, 잘하는 것과 못하는 것' },
            { topic: '난민', points: '이주민과의 차이, 난민 협약' },
            { topic: '재생 에너지와 화석 연료', points: '각각의 예와 장단점' },
            { topic: '저작권', points: '무엇을 왜 보호하는가' },
            { topic: '통계와 그래프의 함정', points: '평균의 함정, 축을 자른 그래프' },
            { topic: '유럽 연합', points: '여러 나라가 뭉친 이유, 유로화, 브렉시트' },
            { topic: '개인 정보', points: '무엇이 개인 정보인가, 왜 지켜야 하는가' },
            { topic: '최저 임금', points: '왜 정하는가, 찬반 논리' },
            { topic: '공정 무역', points: '커피와 초콜릿 값은 누구에게 가는가' },
            { topic: '올림픽', points: '고대 그리스의 기원과 근대 올림픽의 부활' },
        ],
        // 2022 개정 중학교 국어 '읽기(9국02)' — 검증된 실제 성취기준
        units: [
            { code: '9국02-03', statement: '읽기 목적이나 글의 특성을 고려하여 글 내용을 요약한다' },
            { code: '9국02-04', statement: '글에 사용된 다양한 설명 방법을 파악하며 읽는다' },
            { code: '9국02-05', statement: '글에 사용된 다양한 논증 방법을 파악하며 읽는다' },
            { code: '9국02-06', statement: '동일한 화제를 다룬 여러 글을 읽으며 관점과 형식의 차이를 파악한다' },
            { code: '9국02-07', statement: '매체에 드러난 다양한 표현 방법과 의도를 평가하며 읽는다' },
        ],
    },
    // 사회·과학·역사·문학 — v1 온보딩.
    // 국어(9국02)는 검증된 성취기준 코드, 나머지는 2022 개정 교육과정 '영역·단원 주제' 기반
    // (정확한 성취기준 코드는 교과서/NCIC로 확정해 code에 교체 — HANDOFF.md 참조).
    '사회': {
        active: true, difficulty: 3, topicCategory: 'Society',
        // 꼭 알아야 할 기본 상식. 위에서부터 하나씩 나가고, 다 쓰면 가장 오래된 것부터 복습한다.
        items: [
            { topic: '삼권 분립', unit: '사회·정치', points: '입법 행정 사법, 서로 견제하는 이유' },
            { topic: '민주주의와 선거', unit: '사회·정치', points: '선거의 4원칙, 다수결의 한계' },
            { topic: '수요와 공급', unit: '사회·경제', points: '가격이 정해지는 원리' },
            { topic: '헌법과 기본권', unit: '사회·인권', points: '법 중의 법, 기본권의 종류' },
            { topic: '자본주의와 사회주의', unit: '사회·경제', points: '핵심 차이, 애덤 스미스와 마르크스' },
            { topic: '국회와 법이 만들어지는 과정', unit: '사회·정치', points: '법안에서 공포까지' },
            { topic: '재판과 3심제', unit: '사회·인권', points: '민사와 형사, 무죄 추정' },
            { topic: '세계의 종교', unit: '사회·문화', points: '불교 기독교 이슬람교 힌두교의 핵심과 분포' },
            { topic: '세계 인권 선언과 인종 차별', unit: '사회·인권', points: '마틴 루서 킹, 아파르트헤이트와 만델라' },
            { topic: '대통령제와 의원 내각제', unit: '사회·정치', points: '누가 정부를 이끄는가, 나라별 예' },
            { topic: '복지와 사회 보험', unit: '사회·경제', points: '국민연금, 건강 보험' },
            { topic: '이스라엘과 팔레스타인', unit: '사회·쟁점', points: '갈등의 뿌리, 양쪽 입장을 균형 있게' },
            { topic: '세계화', unit: '사회·경제', points: '다국적 기업, 좋은 점과 그늘' },
            { topic: '문화 상대주의', unit: '사회·문화', points: '자문화 중심주의와 비교, 한계' },
            { topic: '노동과 파업', unit: '사회·인권', points: '노동 3권, 근로 계약' },
            { topic: '사형 제도', unit: '사회·쟁점', points: '찬성과 반대의 핵심 근거, 한국의 현황' },
            { topic: '독도', unit: '사회·쟁점', points: '역사적 근거와 국제 쟁점' },
            { topic: '언론의 자유', unit: '사회·정치', points: '제4의 권력, 워터게이트' },
            { topic: '도시화와 젠트리피케이션', unit: '사회·문화', points: '동네가 뜨면 누가 떠나는가' },
            { topic: '핵무기와 NPT', unit: '사회·쟁점', points: '핵 확산 금지 조약, 북한 핵 문제' },
        ],
        units: [
            { code: '사회·정치', statement: '민주주의와 시민의 참여, 정치 과정을 이해한다' },
            { code: '사회·경제', statement: '합리적 선택과 시장·소비 생활을 이해한다' },
            { code: '사회·인권', statement: '인권과 법, 헌법이 보장하는 기본권을 이해한다' },
            { code: '사회·문화', statement: '문화의 다양성과 사회 변동을 이해한다' },
            { code: '사회·쟁점', statement: '사회적 쟁점을 다양한 관점에서 분석·평가한다' },
        ],
    },
    '과학': {
        active: true, difficulty: 3, topicCategory: 'Society',
        // 꼭 알아야 할 기본 상식. 위에서부터 하나씩 나가고, 다 쓰면 가장 오래된 것부터 복습한다.
        items: [
            { topic: '엘니뇨와 라니냐', unit: '과학·지구', points: '적도 동태평양 바닷물 온도 변화, 무역풍, 세계 날씨에 주는 영향' },
            { topic: '지구 온난화와 온실 효과', unit: '과학·지구', points: '온실 효과 자체와 온난화의 차이, 이산화 탄소' },
            { topic: '판 구조론', unit: '과학·지구', points: '지진과 화산이 특정 지역에 몰리는 이유, 불의 고리' },
            { topic: '진화와 자연 선택', unit: '과학·생명', points: '다윈, 갈라파고스, 흔한 오해(원숭이가 사람이 된 것이 아님)' },
            { topic: '계절이 생기는 이유', unit: '과학·지구', points: '자전축의 기울기, 거리 때문이라는 오해' },
            { topic: '중력', unit: '과학·에너지', points: '뉴턴, 무게와 질량의 차이' },
            { topic: '백신과 면역', unit: '과학·생명', points: '제너와 천연두, 몸이 기억하는 원리' },
            { topic: '세균과 바이러스', unit: '과학·생명', points: '차이, 항생제가 감기에 듣지 않는 이유' },
            { topic: '유전자와 DNA', unit: '과학·생명', points: '유전 정보, 이중 나선' },
            { topic: '물의 순환과 상태 변화', unit: '과학·물질', points: '증발, 응결, 구름과 비' },
            { topic: '원자와 분자', unit: '과학·물질', points: '물질을 이루는 알갱이, 물 분자' },
            { topic: '태양계', unit: '과학·지구', points: '행성 순서, 명왕성이 빠진 이유' },
            { topic: '달의 모양 변화와 밀물 썰물', unit: '과학·지구', points: '달의 공전, 달의 인력' },
            { topic: '지동설과 천동설', unit: '과학·지구', points: '코페르니쿠스, 갈릴레이' },
            { topic: '광합성', unit: '과학·생명', points: '식물이 빛으로 양분을 만드는 과정, 산소' },
            { topic: '먹이 사슬과 생태계 평형', unit: '과학·생명', points: '한 종이 사라지면 생기는 일' },
            { topic: '태풍', unit: '과학·지구', points: '생기는 과정, 태풍의 눈, 허리케인과의 관계' },
            { topic: '오존층', unit: '과학·지구', points: '자외선 차단, 프레온 가스와 국제 협약' },
            { topic: '산성과 염기성', unit: '과학·물질', points: '생활 속 예, 중화' },
            { topic: '에너지 보존', unit: '과학·에너지', points: '에너지는 사라지지 않고 바뀐다, 롤러코스터' },
            { topic: '빛과 소리의 속도', unit: '과학·에너지', points: '번개가 천둥보다 먼저인 이유' },
            { topic: '빅뱅', unit: '과학·지구', points: '우주가 팽창한다는 증거' },
            { topic: '공룡의 멸종', unit: '과학·지구', points: '소행성 충돌설과 증거' },
            { topic: '핵분열과 원자력', unit: '과학·에너지', points: '발전 원리, 체르노빌과 후쿠시마' },
        ],
        units: [
            { code: '과학·물질', statement: '물질의 상태 변화와 성질을 이해한다' },
            { code: '과학·에너지', statement: '힘과 운동, 에너지의 전환을 이해한다' },
            { code: '과학·생명', statement: '생명체의 구조와 생태계의 상호작용을 이해한다' },
            { code: '과학·지구', statement: '지구와 우주의 변화, 기후 현상을 이해한다' },
        ],
    },
    '역사': {
        active: true, difficulty: 3, topicCategory: 'Society',
        // 꼭 알아야 할 기본 상식. 위에서부터 하나씩 나가고, 다 쓰면 가장 오래된 것부터 복습한다.
        items: [
            { topic: '4대 문명', unit: '역사·고대', points: '큰 강 옆에서 문명이 시작된 이유, 네 곳의 이름' },
            { topic: '단군 신화와 고조선', unit: '역사·고대', points: '신화 속에 담긴 역사적 의미' },
            { topic: '로마 제국', unit: '역사·세계', points: '공화정에서 제정으로, 카이사르, 길과 법' },
            { topic: '삼국 시대와 신라의 통일', unit: '역사·고대', points: '고구려 백제 신라의 특징' },
            { topic: '고대 그리스와 아테네 민주주의', unit: '역사·세계', points: '직접 민주주의와 그 한계' },
            { topic: '십자군 전쟁', unit: '역사·세계', points: '예루살렘, 원인과 결과' },
            { topic: '고려와 몽골의 침입', unit: '역사·고려조선', points: '강화 천도, 팔만대장경' },
            { topic: '흑사병', unit: '역사·세계', points: '중세 유럽 사회를 바꾼 전염병' },
            { topic: '세종과 훈민정음', unit: '역사·고려조선', points: '만든 이유와 반대한 사람들' },
            { topic: '르네상스', unit: '역사·세계', points: '사람 중심으로 바뀐 생각, 이탈리아 도시들' },
            { topic: '콜럼버스와 대항해 시대', unit: '역사·세계', points: '교류와 원주민의 비극 양쪽' },
            { topic: '종교 개혁', unit: '역사·세계', points: '루터, 면벌부, 인쇄술의 역할' },
            { topic: '임진왜란과 이순신', unit: '역사·고려조선', points: '원인, 명량과 한산도' },
            { topic: '산업 혁명', unit: '역사·세계', points: '증기 기관, 도시와 노동의 변화' },
            { topic: '미국 독립 혁명', unit: '역사·세계', points: '대표 없이 과세 없다, 독립 선언' },
            { topic: '프랑스 혁명', unit: '역사·세계', points: '신분제, 바스티유, 자유와 평등' },
            { topic: '노예제와 링컨', unit: '역사·세계', points: '남북 전쟁, 노예 해방 선언' },
            { topic: '강화도 조약과 개항', unit: '역사·근현대', points: '불평등 조약이란 무엇인가' },
            { topic: '일제 강점기와 3·1 운동', unit: '역사·근현대', points: '배경, 전개, 임시 정부' },
            { topic: '제1차 세계 대전', unit: '역사·세계', points: '사라예보 사건, 동맹이 전쟁을 키운 과정' },
            { topic: '대공황', unit: '역사·세계', points: '1929년 주가 폭락, 뉴딜' },
            { topic: '제2차 세계 대전과 홀로코스트', unit: '역사·세계', points: '나치, 유대인 학살, 원자 폭탄' },
            { topic: '6·25 전쟁과 분단', unit: '역사·근현대', points: '38선과 휴전선의 차이, 정전 협정' },
            { topic: '냉전과 베를린 장벽', unit: '역사·세계', points: '자본주의와 공산주의 진영, 장벽 붕괴' },
            { topic: '4·19 혁명부터 6월 민주 항쟁', unit: '역사·근현대', points: '5·18을 포함한 민주화 과정, 대통령 직선제' },
        ],
        units: [
            { code: '역사·고대', statement: '문명의 형성과 고대 국가의 성립을 이해한다' },
            { code: '역사·고려조선', statement: '고려·조선의 제도와 사회 변화를 이해한다' },
            { code: '역사·근현대', statement: '근현대의 격동과 오늘날에 미친 영향을 이해한다' },
            { code: '역사·세계', statement: '세계사의 교류와 상호 영향을 이해한다' },
        ],
    },
    '국어 · 문학': {
        active: true, difficulty: 3, topicCategory: 'Society',
        // 누구나 아는 실제 고전을 다룬다. 원문을 옮기지 않고 줄거리와 의미를 새로 풀어 쓴다.
        classicWork: true,
        // 꼭 알아야 할 기본 상식. 위에서부터 하나씩 나가고, 다 쓰면 가장 오래된 것부터 복습한다.
        items: [
            { topic: '로미오와 줄리엣', unit: '문학·주제', points: '셰익스피어, 원수 집안, 엇갈린 결말' },
            { topic: '홍길동전', unit: '문학·주제', points: '서얼 차별, 활빈당, 율도국' },
            { topic: '돈키호테', unit: '문학·인물갈등', points: '세르반테스, 풍차, 돈키호테형 인간' },
            { topic: '춘향전', unit: '문학·인물갈등', points: '신분을 넘은 사랑, 변 사또, 암행어사' },
            { topic: '레 미제라블', unit: '문학·주제', points: '위고, 장 발장의 빵, 미리엘 주교' },
            { topic: '심청전', unit: '문학·인물갈등', points: '효와 희생, 공양미 삼백 석' },
            { topic: '베니스의 상인', unit: '문학·인물갈등', points: '셰익스피어, 살 1파운드, 샤일록을 보는 두 시선' },
            { topic: '흥부전', unit: '문학·표현', points: '풍자와 해학, 놀부를 다시 보는 시각' },
            { topic: '어린 왕자', unit: '문학·표현', points: '생텍쥐페리, 여우와 길들임' },
            { topic: '동물 농장', unit: '문학·표현', points: '조지 오웰, 우화로 비판한 권력' },
            { topic: '노인과 바다', unit: '문학·주제', points: '헤밍웨이, 패배와 존엄' },
            { topic: '햄릿', unit: '문학·인물갈등', points: '복수와 망설임, 햄릿형 인간' },
            { topic: '토끼전', unit: '문학·표현', points: '용왕과 토끼의 간, 풍자' },
            { topic: '크리스마스 캐럴', unit: '문학·주제', points: '디킨스, 스크루지의 변화' },
            { topic: '지킬 박사와 하이드', unit: '문학·주제', points: '스티븐슨, 인간의 두 얼굴' },
            { topic: '프랑켄슈타인', unit: '문학·주제', points: '메리 셸리, 괴물의 이름이 아니라는 점, 창조자의 책임' },
            { topic: '소나기', unit: '문학·화자정서', points: '황순원, 소년과 소녀, 첫사랑의 정서' },
            { topic: '운수 좋은 날', unit: '문학·표현', points: '현진건, 반어, 일제 강점기 도시 하층민' },
            { topic: '1984', unit: '문학·주제', points: '조지 오웰, 빅 브라더, 감시 사회' },
            { topic: '갈매기의 꿈', unit: '문학·주제', points: '리처드 바크, 조나단, 자유와 도전' },
        ],
        units: [
            { code: '문학·화자정서', statement: '작품 속 화자의 처지와 정서를 파악한다' },
            { code: '문학·인물갈등', statement: '작품 속 인물의 마음과 갈등을 파악한다' },
            { code: '문학·주제', statement: '작품이 전하려는 주제와 의미를 해석한다' },
            { code: '문학·표현', statement: '비유·상징 등 표현의 효과를 파악한다' },
        ],
    },
    // 주말(토·일): 학교 교과가 아닌 기본 교양(신화·종교·예술·금융·철학).
    '일반상식': {
        active: true, difficulty: 3, topicCategory: 'Society', generalKnowledge: true,
        // 꼭 알아야 할 기본 상식. 위에서부터 하나씩 나가고, 다 쓰면 가장 오래된 것부터 복습한다.
        items: [
            { topic: '노아의 방주', unit: '상식·신화종교', points: '성경 창세기의 대홍수 이야기, 다른 문명의 홍수 신화(길가메시), 오늘날 비유로 쓰이는 예(종자 저장고)' },
            { topic: '돈의 역사', unit: '상식·금융', points: '물물 교환에서 지폐까지, 금 본위제' },
            { topic: '트로이 목마', unit: '상식·신화종교', points: '트로이 전쟁, 컴퓨터 악성 코드 이름의 유래' },
            { topic: '레오나르도 다빈치와 모나리자', unit: '상식·예술', points: '르네상스형 인간, 유명해진 도난 사건' },
            { topic: '아담과 이브, 선악과', unit: '상식·신화종교', points: '창세기 이야기, 원죄, 금단의 열매라는 표현' },
            { topic: '주식과 주식회사', unit: '상식·금융', points: '회사를 나눠 갖는다는 뜻, 동인도 회사' },
            { topic: '판도라의 상자', unit: '상식·신화종교', points: '남은 희망, 오늘날의 쓰임' },
            { topic: '피카소와 게르니카', unit: '상식·예술', points: '입체주의, 전쟁을 고발한 그림' },
            { topic: '모세와 십계명', unit: '상식·신화종교', points: '출애굽기, 홍해, 유대교의 뿌리' },
            { topic: '은행과 이자', unit: '상식·금융', points: '은행이 돈을 버는 법, 복리' },
            { topic: '다윗과 골리앗', unit: '상식·신화종교', points: '약자가 강자를 이기는 비유로 쓰이는 까닭' },
            { topic: '베토벤', unit: '상식·예술', points: '청력 상실, 합창 교향곡' },
            { topic: '이카로스의 날개', unit: '상식·신화종교', points: '다이달로스, 욕심과 추락의 비유' },
            { topic: '거품 경제', unit: '상식·금융', points: '튤립 파동, 1997년 외환 위기와 구분' },
            { topic: '오이디푸스', unit: '상식·신화종교', points: '스핑크스의 수수께끼, 운명' },
            { topic: '고흐', unit: '상식·예술', points: '별이 빛나는 밤, 살아서 인정받지 못한 화가' },
            { topic: '바벨탑', unit: '상식·신화종교', points: '언어가 나뉜 이야기, 오만의 비유' },
            { topic: '기준 금리', unit: '상식·금융', points: '한국은행이 금리를 올리고 내리는 이유' },
            { topic: '아킬레우스의 발뒤꿈치', unit: '상식·신화종교', points: '아킬레스건, 치명적 약점' },
            { topic: '미켈란젤로와 천지 창조', unit: '상식·예술', points: '시스티나 성당 천장화, 다비드상' },
            { topic: '부처의 삶과 불교', unit: '상식·신화종교', points: '싯다르타의 출가, 깨달음' },
            { topic: '보험', unit: '상식·금융', points: '위험을 나누는 원리' },
            { topic: '예수의 삶과 크리스마스', unit: '상식·신화종교', points: '탄생과 십자가, 서기의 기준' },
            { topic: '모차르트', unit: '상식·예술', points: '신동의 빛과 그늘, 살리에리 독살설은 근거가 없다는 점' },
            { topic: '무함마드와 이슬람교', unit: '상식·신화종교', points: '메카, 쿠란, 라마단' },
            { topic: '저축과 투자', unit: '상식·금융', points: '위험과 수익, 분산 투자' },
            { topic: '북유럽 신화', unit: '상식·신화종교', points: '토르와 오딘, 요일 이름의 유래' },
            { topic: '만리장성과 피라미드', unit: '상식·예술', points: '왜 만들었나, 흔한 오해' },
            { topic: '소크라테스의 질문', unit: '상식·철학', points: '너 자신을 알라, 독배' },
            { topic: '공자와 논어', unit: '상식·철학', points: '인과 예, 유교가 한국에 남긴 것' },
            { topic: '플라톤의 동굴', unit: '상식·철학', points: '보이는 것이 전부인가' },
            { topic: '데카르트의 의심', unit: '상식·철학', points: '나는 생각한다, 그러므로 존재한다' },
            { topic: '트롤리 딜레마', unit: '상식·철학', points: '공리주의와 의무론, 정답이 없는 질문' },
            { topic: '노벨상', unit: '상식·교양', points: '다이너마이트와 유언, 여섯 개 부문' },
        ],
        units: [
            { code: '상식·신화종교', statement: '세계 문화의 바탕이 된 신화와 종교 이야기를 이해한다' },
            { code: '상식·예술', statement: '대표적인 예술가와 작품에 담긴 이야기를 이해한다' },
            { code: '상식·금융', statement: '돈과 시장이 움직이는 기본 원리를 이해한다' },
            { code: '상식·철학', statement: '철학자의 핵심 질문을 이해하고 자기 생각을 세운다' },
            { code: '상식·교양', statement: '뉴스와 대화에 자주 나오는 교양 지식을 이해한다' },
        ],
    },
};

const WEEKDAY_KOR = ['일', '월', '화', '수', '목', '금', '토'];

// ── KST(Asia/Seoul) 기준 시각 유틸 ───────────────────────────
// GitHub Actions는 UTC로 돈다(18:17 UTC cron = 03:17 KST 다음 날).
// 요일·회전·날짜를 KST로 계산해야 요일제가 KST 요일에 정확히 맞는다.
const KST_OFFSET = 9 * 3600 * 1000;
/** 입력 시각을 KST 벽시계로 옮긴 Date (UTC 필드가 KST 값이 됨) */
function toKst(date) {
    return new Date(date.getTime() + KST_OFFSET);
}
/** KST 기준 요일(0=일~6=토) */
function kstDow(date) {
    return toKst(date).getUTCDay();
}
/** KST 기준 오늘 날짜 YYYY-MM-DD */
export function kstDateStr(date = new Date()) {
    return toKst(date).toISOString().slice(0, 10);
}

/** KST 날짜 기반 결정적 회전 인덱스 (같은 KST 날 = 같은 단원, 날마다 다름) */
function dayIndex(date) {
    return Math.floor(toKst(date).getTime() / 86400000);
}

/** 고른 상식 항목을 편성에 반영. 항목에 unit이 있으면 단원도 맞춘다(소재와 단원이 어긋나지 않게). */
export function applyItem(plan, item) {
    if (!item) return plan;
    plan.topic = item.topic;
    plan.points = item.points;
    if (item.unit) plan.unit = CURRICULUM[plan.subject].units.find((u) => u.code === item.unit);
    return plan;
}

function buildPlan(subject, cfg, weekday, date) {
    const plan = {
        mode: 'lesson', weekday, subject,
        unit: cfg.units[dayIndex(date) % cfg.units.length],   // 단원 회전(항목에 unit이 없을 때)
        difficulty: cfg.difficulty,
        topicCategory: cfg.topicCategory || null,
        classicWork: cfg.classicWork || false,
        generalKnowledge: cfg.generalKnowledge || false,
        items: cfg.items,   // 생성기가 과거 기록을 보고 아직 안 나간 항목으로 교체
    };
    return applyItem(plan, cfg.items[0]);
}

/**
 * 오늘의 편성 계획.
 *  평일 → 교과 / 주말 → 일반상식. 둘 다 온보딩되면 lesson.
 *  미온보딩 교과 요일 → {mode:'news', subject}  (성취기준 확정 전까지 뉴스)
 *  온보딩된 요일 → {mode:'lesson', subject, unit, difficulty, topic, points, items}
 */
export function pickPlan(date) {
    const dow = kstDow(date);
    const weekday = WEEKDAY_KOR[dow];
    const subject = SUBJECT_BY_WEEKDAY[dow];
    if (!subject) return { mode: 'news', weekday };            // 편성 없음(안전망)
    const cfg = CURRICULUM[subject];
    if (!cfg || !cfg.active || cfg.units.length === 0) {
        return { mode: 'news', weekday, subject };             // 미온보딩 → 뉴스 폴백
    }
    return buildPlan(subject, cfg, weekday, date);
}

/**
 * 특정 교과를 요일 무관하게 강제 편성 (수동 테스트/FORCE_SUBJECT용).
 * 미온보딩/미존재 교과면 null 반환(호출부에서 pickPlan 폴백).
 */
export function planForSubject(subject, date) {
    const cfg = CURRICULUM[subject];
    if (!cfg || !cfg.active || cfg.units.length === 0) return null;
    const weekday = WEEKDAY_KOR[kstDow(date)];
    return buildPlan(subject, cfg, weekday, date);
}
