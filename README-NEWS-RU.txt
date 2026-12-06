Автоновости для вкладки Interesting News

Как работает: каждый час робот читает ленты из automation/sources.json.
ИИ сортирует новые новости: красные (срочные) публикуются сразу,
лучшая жёлтая раз в 2 дня, лучшая серая раз в неделю. Остальное пропускается.

Что где лежит:
  news/                      — опубликованные новости (робот пишет сюда сам)
  automation/sources.json    — список источников (можно добавлять/удалять)
  automation/settings.json   — частота жёлтых/серых, тематика, модель ИИ
  automation/template.html   — шаблон страницы новости (в стиле статей)
  .github/workflows/news.yml — расписание: каждый час

Ручной запуск: GitHub -> Actions -> Legal news robot -> Run workflow.
Режим с одобрением: Settings -> Secrets and variables -> Actions -> Variables ->
  New variable: PUBLISH_MODE = review
