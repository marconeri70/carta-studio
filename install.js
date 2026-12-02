'use strict';

const installButton = document.querySelector('#install-app');
const standalone = window.matchMedia('(display-mode: standalone)');
let installPrompt;

function updateInstallButton() {
  installButton.hidden = standalone.matches || navigator.standalone === true;
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  updateInstallButton();
});

window.addEventListener('appinstalled', () => {
  installPrompt = undefined;
  installButton.hidden = true;
});

standalone.addEventListener('change', updateInstallButton);
updateInstallButton();

installButton.addEventListener('click', async () => {
  const help = document.querySelector('#install-help');
  if (!installPrompt) {
    help.showModal();
    return;
  }
  const prompt = installPrompt;
  installPrompt = undefined;
  try {
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === 'accepted') installButton.hidden = true;
  } catch {
    help.showModal();
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((error) => {
    console.warn('Registrazione di Carta Studio non riuscita', error);
  });
}
