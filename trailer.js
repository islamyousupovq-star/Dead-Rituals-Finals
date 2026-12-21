const v = document.querySelector('video')
if (v) {
  v.addEventListener('play', () => document.body.classList.add('is-playing'))
  v.addEventListener('pause', () => document.body.classList.remove('is-playing'))
}
