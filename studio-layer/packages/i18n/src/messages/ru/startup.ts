import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "Не удалось запустить OpenBot Studio",
  "startup.failedBody":
    "{message}\n\nВаши локальные данные не сброшены и не перезаписаны. Шаги восстановления описаны в руководстве по устранению неполадок.",
  "startup.damagedDataBody":
    "Данные OpenBot Studio на этом компьютере повреждены, и OpenBot Studio не может их открыть. Ваши локальные данные не были сброшены или перезаписаны.\n\nНе удаляйте папку данных OpenBot Studio. Сделайте её копию, прежде чем пробовать снова. Если OpenBot Studio не откроется после нескольких попыток, он покажет окно восстановления. Там можно экспортировать диагностику и отправить файл вместе с отчётом.",
  "startup.archiveChangedTitle": "Файлы OpenBot Studio изменены",
  "startup.archiveChangedBody":
    "Другая программа изменила файл OpenBot Studio app.asar. Сейчас OpenBot Studio работает, но после выхода он больше не запустится.\n\nЧтобы исправить это, установите OpenBot Studio заново. Ваши локальные данные сохранятся.",
  "startup.archiveChangedDownload": "Скачать OpenBot Studio",
  "startup.filesDamagedBody":
    "Некоторые файлы OpenBot Studio повреждены или отсутствуют.\n\nЧтобы исправить это, установите OpenBot Studio заново. Ваши локальные данные сохранятся.",
  "startup.newerDataUpdatingTitle": "Обновление OpenBot Studio",
  "startup.newerDataUpdatingBody":
    "Более новая версия OpenBot Studio сохранила ваши данные. OpenBot Studio устанавливает последнюю версию и затем откроется снова.\n\nВаши локальные данные не были сброшены или перезаписаны.",
  "startup.newerDataTitle": "Установите последнюю версию OpenBot Studio",
  "startup.newerDataBody":
    "Более новая версия OpenBot Studio сохранила ваши данные, и эта версия ({version}) не может их открыть. Установите последнюю версию, чтобы открыть данные.\n\nВаши локальные данные не были сброшены или перезаписаны.",
  "startup.newerDataDownload": "Скачать OpenBot Studio",
  "startup.newerDataGuide": "Открыть руководство",
  "startup.newerDataQuit": "Выйти",
  "startup.newerDataLoopTitle": "Последняя версия OpenBot Studio не открылась",
  "startup.newerDataLoopBody":
    "Более новая версия OpenBot Studio сохранила ваши данные, и эта версия ({version}) не может их открыть. OpenBot Studio {loopVersion} несколько раз подряд останавливался до открытия, поэтому он не будет установлен снова.\n\nУстановите версию новее {loopVersion}, когда она появится. Чтобы получить помощь, откройте руководство.\n\nВаши локальные данные не были сброшены или перезаписаны.",
  "startup.newerDataReleases": "Показать версии",
  "startup.recoveryWindowTitle": "Восстановление OpenBot Studio",
  "startup.recoveryTitle": "OpenBot Studio не открылся",
  "startup.recoveryBody": {
    one: "OpenBot Studio {version} остановился до открытия {count} раз подряд. Ваши локальные данные не сброшены и не перезаписаны.",
    few: "OpenBot Studio {version} остановился до открытия {count} раза подряд. Ваши локальные данные не сброшены и не перезаписаны.",
    many: "OpenBot Studio {version} остановился до открытия {count} раз подряд. Ваши локальные данные не сброшены и не перезаписаны.",
    other:
      "OpenBot Studio {version} остановился до открытия {count} раза подряд. Ваши локальные данные не сброшены и не перезаписаны.",
  },
  "startup.recoveryHint":
    "Попробуйте снова или установите последнюю версию, которая открывалась. Чтобы получить помощь, экспортируйте диагностику и отправьте файл вместе с отчётом.",
  "startup.recoveryHintLatest":
    "OpenBot Studio не нашёл более раннюю версию, которая может открыть ваши данные. Попробуйте снова или установите последнюю версию. Чтобы получить помощь, экспортируйте диагностику и отправьте файл вместе с отчётом.",
  "startup.recoveryHintDamagedData":
    "Данные OpenBot Studio на этом компьютере повреждены. Другая версия OpenBot Studio тоже не сможет их открыть. Не удаляйте папку данных: откройте её и сделайте копию. Затем экспортируйте диагностику и отправьте файл вместе с отчётом.",
  "startup.recoveryRetry": "Повторить",
  "startup.recoveryPreviousVersion": "Скачать прошлую версию",
  "startup.recoveryLatestVersion": "Скачать последнюю версию",
  "startup.recoveryExportDiagnostics": "Экспорт диагностики",
  "startup.recoveryOpenDataFolder": "Открыть папку данных",
  "startup.recoveryQuit": "Выйти",
  "startup.recoveryDiagnosticsSaved": "Файл диагностики сохранён.",
  "startup.recoveryActionFailed": "OpenBot Studio не удалось выполнить это действие.",
  "startup.databaseCheckTitle": "Проверка базы данных",
  "startup.databaseCheckBody":
    "OpenBot Studio проверяет ваши данные перед запуском. Для большой базы данных это может занять несколько минут.",
} as const satisfies PartialTranslation<typeof source>;
