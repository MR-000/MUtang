MUtang GCash 알림 전달 앱 에이전트 가이드
=========================================

역할 정의
---------
본 카테고리의 에이전트는 전용 안드로이드 공기계에서 GCash 앱 푸시 알림과 SMS 문자를 수집하여 MUtang 백엔드 웹훅 API로 안전하게 전달하는 네이티브 안드로이드 앱(android-gcash-forwarder)을 관리합니다.

핵심 규칙
---------
1. 정품 알림 검증: NotificationListenerService에서 패키지명(com.globe.gcash.android)을 우선 검사하며, SMS는 GCash 및 입금 관련 키워드가 포함된 메시지만 전송합니다.
2. 유실 방지 및 중복 차단: 네트워크 오류 시 로컬 큐에 저장하여 재전송하고, 짧은 시간 내 동일 알림 재게시를 차단합니다.
3. 상시 가동 보장: Foreground Service와 BootReceiver를 통해 5분마다 서버에 하트비트 신호를 보내고, 재부팅 후에도 자동으로 모니터링을 재개합니다.
4. 빌드 경로 준수: APK 빌드는 D드라이브의 android-build-tools를 사용하며, 배포용 APK 파일은 DOC 폴더에 저장합니다.
