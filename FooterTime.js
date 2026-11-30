const dateElement = document.querySelector('.current-date');
const timeElement = document.querySelector('.current-time');
const yearElement = document.querySelector('.current-year');

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' });
const timeFormat = new Intl.DateTimeFormat('fr-FR', { timeStyle: 'medium' });

function updateFooterTime() {
    const now = new Date();

    if (dateElement) dateElement.textContent = dateFormat.format(now);
    if (timeElement) timeElement.textContent = timeFormat.format(now);
    if (yearElement) yearElement.textContent = now.getFullYear();
}

updateFooterTime();
setInterval(updateFooterTime, 1000);
