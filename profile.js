let cropper = null;
let currentUser = null;

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) throw new Error();
    const user = await res.json();
    currentUser = user;
    
    document.getElementById('userNickname').textContent = user.nickname.toUpperCase();
    document.getElementById('profileNameDisplay').textContent = user.nickname;
    document.getElementById('userRole').textContent = user.role.charAt(0).toUpperCase() + user.role.slice(1);
    
    if (user.created_at) {
        document.getElementById('regDate').textContent = new Date(user.created_at).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' });
    }
    
    document.getElementById('userBalance').textContent = user.balance || 0;
    document.getElementById('userId').textContent = '#' + String(user.id).padStart(4, '0');
    document.getElementById('settingsEmail').textContent = user.email;

    if (user.avatar_url) {
      updateAvatarView(user.avatar_url);
    }

    renderLibrary(user.has_game);
    await loadShopProduct();

    if (user.role === 'admin') {
      const btnAdmin = document.getElementById('btnAdmin');
      if (btnAdmin) btnAdmin.hidden = false;
    }

    const pendingPaymentId = localStorage.getItem('pending_payment_id');
    if (pendingPaymentId) {
        checkPaymentStatus(pendingPaymentId);
    }

  } catch (e) {
    console.error(e);
    window.location.href = '/';
  }

  const tabs = document.querySelectorAll('[data-tab]');
  const pages = document.querySelectorAll('.page');
  
  tabs.forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.tagName === 'A') return;

      tabs.forEach(b => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      const tabName = btn.dataset.tab;
      
      pages.forEach(p => p.hidden = true);
      const page = document.getElementById(`page-${tabName}`);
      if(page) {
        page.hidden = false;
        page.classList.remove('page-enter');
        requestAnimationFrame(() => page.classList.add('page-enter'));
      }
    });
  });

  initCropper();

  if (window.location.hash === '#shop') {
    document.querySelector('[data-tab="shop"]')?.click();
  }
});



function renderLibrary(hasGame) {
  const container = document.getElementById('libraryContent');
  if (!container) return;

  if (hasGame) {
    container.innerHTML = `
      <div class="game-owned-card">
         <div class="game-owned-img"><img src="icon.png" alt=""></div>
         <div class="game-owned-info">
           <h4>Dead Rituals</h4>
           <p style="color:#4f4">Куплено</p>
         </div>
         <button class="btn-buy" style="padding: 6px 15px; font-size:12px;" disabled title="Лаунчер появится после релиза">Скоро</button>
      </div>
    `;
    const shopBtn = document.querySelector('.shop-footer .btn-buy');
    if(shopBtn) {
        shopBtn.textContent = 'Уже куплено';
        shopBtn.disabled = true;
        shopBtn.style.background = '#333';
        shopBtn.style.cursor = 'default';
        shopBtn.removeAttribute('onclick');
    }
  } else {
    container.innerHTML = `
      <div class="games-list-empty">
        <div class="empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h8a6 6 0 0 1 5.6 8.2l-1.2 3a2 2 0 0 1-3.3.7L15 16H9l-2.1 1.9a2 2 0 0 1-3.3-.7l-1.2-3A6 6 0 0 1 8 6Z"/><path d="M7 11v4m-2-2h4m7-1h.01m2 2h.01"/></svg></div>
        <p>Покупок нет</p>
        <button class="btn-small-outline" onclick="document.querySelector('[data-tab=shop]').click()">В магазин</button>
      </div>
    `;
  }
}

async function loadShopProduct() {
  try {
    const res = await fetch('/api/shop/products');
    if (!res.ok) return;
    const data = await res.json();
    const product = data.products?.[0];
    if (!product) return;
    const price = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: product.currency }).format(product.price);
    document.getElementById('shopPrice').textContent = price;
    document.getElementById('payAmount').textContent = price;
    const cover = document.getElementById('shopCover');
    if (cover && product.cover_url) cover.src = product.cover_url;
  } catch (error) {
    console.error('Не удалось загрузить магазин:', error);
  }
}


window.buyGame = () => {
    if (currentUser?.has_game) return;
    document.getElementById('payModal').hidden = false;
};

window.closePayModal = () => {
    document.getElementById('payModal').hidden = true;
};

window.processBalancePurchase = async () => {
    const btn = document.querySelector('.btn-balance-pay');
    btn.disabled = true;
    try {
        const res = await fetch('/api/shop/buy-balance', { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return alert(data.error || 'Не удалось выполнить покупку');
        alert('Покупка сохранена. Игра добавлена в библиотеку.');
        window.location.reload();
    } catch (error) {
        alert('Ошибка соединения с сервером');
    } finally {
        btn.disabled = false;
    }
};

window.processPayment = async () => {
    const btn = document.querySelector('.btn-confirm-pay');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Создание платежа...';

    try {
        const res = await fetch('/api/payment/create', { method: 'POST' });
        const data = await res.json();

        if (data.ok) {
            localStorage.setItem('pending_payment_id', data.payment_id);
            window.location.href = data.confirmation_url;
        } else {
            alert('Ошибка: ' + (data.error || 'Не удалось создать платеж'));
            btn.disabled = false;
            btn.textContent = originalText;
        }
    } catch (e) {
        console.error(e);
        alert('Ошибка соединения с сервером');
        btn.disabled = false;
        btn.textContent = originalText;
    }
};

async function checkPaymentStatus(paymentId) {
    try {
        const res = await fetch('/api/payment/check', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ payment_id: paymentId })
        });
        const data = await res.json();

        if (!res.ok) {
            localStorage.removeItem('pending_payment_id');
            return;
        } else if (data.status === 'succeeded') {
            localStorage.removeItem('pending_payment_id');
            alert('Оплата прошла успешно! Игра добавлена в библиотеку.');
            window.location.reload(); 
        } else if (data.status === 'canceled') {
            localStorage.removeItem('pending_payment_id');
            alert('Платеж был отменен.');
        } else {
            console.log('Статус платежа:', data.status);
        }
    } catch (e) {
        console.error('Ошибка проверки статуса:', e);
    }
}



function updateAvatarView(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/avatars/')) return;
  const fullUrl = `${url}?t=${Date.now()}`;
  const container = document.getElementById('avatarContainer');
  if (container) {
      container.innerHTML = `<img src="${fullUrl}" alt="Avatar">`;
  }
}

window.logout = async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/';
};

window.changeEmail = async () => {
    const email = prompt('Новая почта:');
    if(!email) return;
    try {
        const res = await fetch('/api/user/email', { 
            method: 'POST', 
            headers: {'Content-Type':'application/json'}, 
            body: JSON.stringify({newEmail: email}) 
        });
        if(res.ok) {
            document.getElementById('settingsEmail').textContent = email;
            alert('Почта изменена');
        } else {
            const data = await res.json().catch(() => ({}));
            alert(data.error || 'Не удалось изменить почту');
        }
    } catch(e) { alert('Ошибка сети'); }
};

window.changePass = async () => {
    const pass = prompt('Новый пароль:');
    if(!pass) return;
    try {
        const res = await fetch('/api/user/password', { 
            method: 'POST', 
            headers: {'Content-Type':'application/json'}, 
            body: JSON.stringify({newPassword: pass}) 
        });
        if(res.ok) alert('Пароль изменен'); else {
            const data = await res.json().catch(() => ({}));
            alert(data.error || 'Не удалось изменить пароль');
        }
    } catch(e) { alert('Ошибка сети'); }
};

window.deleteAccount = async () => { alert('Эта функция отключена администратором.'); };

function initCropper() {
  const avatarInput = document.getElementById('avatarInput');
  const cropModal = document.getElementById('cropModal');
  const cropImage = document.getElementById('cropImage');
  const cancelCrop = document.getElementById('cancelCrop');
  const saveCrop = document.getElementById('saveCrop');

  if (avatarInput) {
    avatarInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (!window.Cropper) {
        uploadAvatar(file);
        avatarInput.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        cropImage.src = ev.target.result;
        cropModal.style.display = 'flex';
        cropModal.hidden = false;
        
        if (cropper) cropper.destroy();
        cropper = new Cropper(cropImage, {
          aspectRatio: 1,
          viewMode: 1,
          autoCropArea: 1
        });
        avatarInput.value = '';
      };
      reader.readAsDataURL(file);
    });
  }

  if (cancelCrop) {
    cancelCrop.addEventListener('click', () => {
      cropModal.style.display = 'none';
      cropModal.hidden = true;
      if (cropper) cropper.destroy();
    });
  }

  if (saveCrop) {
    saveCrop.addEventListener('click', () => {
      if (!cropper) return;
      
      cropper.getCroppedCanvas({
        width: 300, 
        height: 300,
        imageSmoothingQuality: 'high'
      }).toBlob(async (blob) => {
        if (!blob) return;

        const fd = new FormData();
        fd.append('avatar', blob, 'avatar.png');

        try {
          const res = await fetch('/api/user/avatar', { method: 'POST', body: fd });
          let data;
          try { data = await res.json(); } catch(e) { data = {}; }

          if (res.ok && data.ok) {
            updateAvatarView(data.url);
            cropModal.style.display = 'none';
            cropModal.hidden = true;
            cropper.destroy();
          } else {
            alert('Ошибка сервера');
          }
        } catch (e) {
          alert('Ошибка сети');
        }
      }, 'image/png');
    });
  }
}

async function uploadAvatar(file) {
  const fd = new FormData();
  fd.append('avatar', file, file.name || 'avatar.png');
  try {
    const res = await fetch('/api/user/avatar', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return alert(data.error || 'Не удалось загрузить аватар');
    updateAvatarView(data.url);
  } catch (error) {
    alert('Ошибка соединения с сервером');
  }
}
