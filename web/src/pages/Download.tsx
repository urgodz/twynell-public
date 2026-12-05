export default function Download() {
  return (
    <div className="flex flex-col gap-4 max-w-lg mx-auto">
      <div className="card text-center">
        <div className="font-display text-rose text-2xl mb-2">📥 Скачать Twynell</div>
        <p className="text-blush/60 text-sm">Выбери платформу для установки</p>
      </div>

      <a href="/downloads/Twynell.apk" className="card flex items-center gap-4 hover:ring-1 hover:ring-rose transition">
        <span className="text-4xl">📱</span>
        <div className="flex-1">
          <div className="font-semibold text-rose">Android (.apk)</div>
          <div className="text-blush/50 text-xs">Установи APK-файл на телефон. Может потребоваться разрешить установку из неизвестных источников.</div>
        </div>
        <span className="text-blush/30 text-xs">~3 MB</span>
      </a>

      <a href="/downloads/Twynell-Installer.exe" className="card flex items-center gap-4 hover:ring-1 hover:ring-rose transition">
        <span className="text-4xl">🖥</span>
        <div className="flex-1">
          <div className="font-semibold text-rose">Windows (.exe)</div>
          <div className="text-blush/50 text-xs">Установщик для Windows 10/11. Приложение с треем, автообновлением и встроенным браузером.</div>
        </div>
        <span className="text-blush/30 text-xs">~80 MB</span>
      </a>

      <div className="card flex items-center gap-4">
        <span className="text-4xl">🍎</span>
        <div className="flex-1">
          <div className="font-semibold text-rose">iPhone / iPad</div>
          <div className="text-blush/50 text-xs">
            Открой <b>example.com</b> в Safari → нажми «Поделиться» → «На экран "Домой"».
            Установится как полноценное приложение (PWA).
      </div>
    </div>
      </div>
    </div>
  );
}
