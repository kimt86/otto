# claude-video (watch) — OTTO 가 쓰는 부분만

- 출처: https://github.com/bradautomates/claude-video (MIT, LICENSE 그대로). 아카디브 vendor/claude-video(커밋 79c7cd0 에 고정)의 `skills/watch/scripts` 를 2026-11-10 복사(setup.py·build-skill.sh 뺌). OTTO 에는 2026-12-15 모모 vendor 에서 그대로 옮김(U25 때 빠졌음).
- 쓰는 곳: apps/core/src/videos/watch.ts — 「영상 글」 video 모드에서 `python3 -I -B watch.py <주소> --engine local --no-whisper` 로 프레임·타임스탬프 자막을 뽑는다.
- 파이썬 표준 라이브러리만 쓴다(가상 환경·pip 없음). 바깥 도구는 yt-dlp·ffmpeg·ffprobe.
- 고치지 않는다. 바꾸려면 원본 저장소에서 다시 복사한다.
