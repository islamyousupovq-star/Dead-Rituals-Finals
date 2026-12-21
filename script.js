const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s))

const body = document.body
const header = $('[data-header]')
const navToggle = $('[data-nav-toggle]')
const nav = $('[data-nav]')

const closeNav = () => {
  body.classList.remove('nav-open')
  navToggle?.setAttribute('aria-expanded', 'false')
}
const openNav = () => {
  body.classList.add('nav-open')
  navToggle?.setAttribute('aria-expanded', 'true')
}

navToggle?.addEventListener('click', () => {
  body.classList.contains('nav-open') ? closeNav() : openNav()
})

nav?.addEventListener('click', (e) => {
  const a = e.target.closest('a')
  if (!a) return
  closeNav()
})

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeNav()
    closeModal()
  }
})

$$('a[href^="#"]').forEach(a => {
  a.addEventListener('click', (e) => {
    const id = a.getAttribute('href')
    const target = $(id)
    if (!target) return
    e.preventDefault()
    const headerH = header?.offsetHeight || 0
    const y = target.getBoundingClientRect().top + window.scrollY - headerH + 1
    window.scrollTo({ top: y, behavior: 'smooth' })
  })
})

const revealEls = $$('[data-reveal]')
revealEls.forEach(el => {
  const d = el.getAttribute('data-delay')
  if (d) el.style.transitionDelay = `${Number(d)}ms`
})

if ('IntersectionObserver' in window) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return
      entry.target.classList.add('in-view')
      observer.unobserve(entry.target)
    })
  }, { threshold: 0.12, rootMargin: '0px 0px -10% 0px' })
  revealEls.forEach(el => revealObserver.observe(el))
} else {
  revealEls.forEach(el => el.classList.add('in-view'))
}

const themeSection = $('[data-theme-section="facts"]')
if (themeSection) {
  const themeObserver = new IntersectionObserver((entries) => {
    const entry = entries[0]
    body.classList.toggle('theme-facts', entry.isIntersecting)
  }, { threshold: 0.35 })
  themeObserver.observe(themeSection)
}

const heroBg = $('.hero-bg')
let parallaxTicking = false
window.addEventListener('scroll', () => {
  if (!heroBg || parallaxTicking) return
  parallaxTicking = true
  window.requestAnimationFrame(() => {
    heroBg.style.transform = `translate3d(0, ${window.scrollY * 0.10}px, 0)`
    parallaxTicking = false
  })
}, { passive: true })

const facts = $('.facts')
if (facts) {
  const factsObserver = new IntersectionObserver((entries) => {
    facts.classList.toggle('is-visible', entries[0].isIntersecting)
  }, { threshold: 0.20, rootMargin: '0px 0px -10% 0px' })
  factsObserver.observe(facts)
}

const openModal = (id) => {
  const m = document.getElementById(id)
  if (!m) return
  m.classList.add('is-open')
  m.setAttribute('aria-hidden', 'false')
  body.classList.add('modal-open')
  m.querySelector('button, a, input')?.focus()
}

const closeModal = (id) => {
  const m = id ? document.getElementById(id) : document.querySelector('.modal.is-open')
  if (!m) return
  m.classList.remove('is-open')
  m.setAttribute('aria-hidden', 'true')
  if (!document.querySelector('.modal.is-open')) body.classList.remove('modal-open')
}

$$('[data-open-modal]').forEach(btn => {
  btn.addEventListener('click', () => openModal(btn.getAttribute('data-open-modal')))
})

$$('[data-close-modal]').forEach(btn => {
  btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')))
})

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  closeNav()
  document.querySelectorAll('.modal.is-open').forEach(m => closeModal(m.id))
})

document.addEventListener('DOMContentLoaded', () => {
  const btnBuyMain = document.getElementById('btnBuyMain');
  
  if (btnBuyMain) {
    btnBuyMain.addEventListener('click', async (e) => {
      e.preventDefault();
      
      try {
        const res = await fetch('/api/auth/me');
        if (res.ok) {
          window.location.href = '/profile#shop'; 
        } else {
          const modalAuth = document.getElementById('auth-modal');
          if (modalAuth) {
             if (typeof openModal === 'function') openModal('auth-modal');
             else {
               modalAuth.classList.add('is-open');
               modalAuth.setAttribute('aria-hidden', 'false');
               document.body.classList.add('modal-open');
             }
          }
        }
      } catch (err) {
        console.error(err);
        const modalAuth = document.getElementById('auth-modal');
        if(modalAuth) openModal('auth-modal');
      }
    });
  }
});

async function handleGameDownload(e) {
  e.preventDefault()
  try {
    const res = await fetch('/api/game/status', { headers: { Accept: 'application/json' } })
    const data = res.ok ? await res.json() : { available: false }
    if (data.available) {
      window.location.href = '/download-game'
      return
    }
  } catch (err) {
    console.error(err)
  }
  openModal('dev-modal')
}

$$('[data-download-game]').forEach(btn => {
  btn.addEventListener('click', handleGameDownload)
})
