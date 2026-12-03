; 파이썬 AI 워커(resources\worker)를 설치 폴더에 바로 푼다. scripts/bundle.mjs 의 pack 단계가 만든 압축이다.
!macro customInstall
  SetCompress off
  File /oname=$PLUGINSDIR\worker.7z "${PROJECT_DIR}\bundle-cache\worker.7z"
  SetCompress auto
  SetOutPath "$INSTDIR\resources"
  Nsis7z::Extract "$PLUGINSDIR\worker.7z"
  Delete "$PLUGINSDIR\worker.7z"
  SetOutPath "$INSTDIR"
!macroend
