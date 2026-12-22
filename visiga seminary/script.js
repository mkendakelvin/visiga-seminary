/* Visiga Seminary local photo manager.
   Images are saved to IndexedDB in THIS browser only; no photos are sent to a server.
   Hosting the site publicly will require a backend/cloud storage for shared uploads. */
(() => {
  'use strict';
  const DB_NAME = 'visiga-seminary-photos';
  const STORE = 'photos';
  const COVER = 'visiga-cover-id';
  const MAX_BYTES = 5 * 1024 * 1024;
  const TYPES = new Set(['image/jpeg','image/png','image/webp','image/gif']);
  const grid = document.getElementById('gallery-grid');
  const manageList = document.getElementById('manage-list');
  const hero = document.getElementById('hero-photo');
  const input = document.getElementById('photo-input');
  const status = document.getElementById('upload-status');
  const clearCover = document.getElementById('clear-cover');
  const menu = document.getElementById('menu-button');
  const nav = document.getElementById('site-nav');
  document.getElementById('year').textContent = String(new Date().getFullYear());
  menu.addEventListener('click', () => {
    const opened = nav.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(opened));
    menu.setAttribute('aria-label', opened ? 'Close menu' : 'Open menu');
    menu.textContent = opened ? '✕' : '☰';
  });
  nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    nav.classList.remove('open');menu.setAttribute('aria-expanded','false');menu.setAttribute('aria-label','Open menu');menu.textContent='☰';
  }));
  function openDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('Browser storage is unavailable.')); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, {keyPath:'id',autoIncrement:true});
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open storage.'));
    });
  }
  async function transact(mode, operation) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      const req = operation(store);
      req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onerror = () => { db.close(); reject(tx.error || Error('Storage failed.')); };
      tx.onabort = () => { db.close(); reject(tx.error || Error('Storage was cancelled.')); };
    });
  }
  const allPhotos = () => transact('readonly', store => store.getAll());
  const savePhoto = file => transact('readwrite', store => store.add({name:file.name,blob:file,added:Date.now()}));
  const deletePhoto = id => transact('readwrite', store => store.delete(id));
  let liveUrls = [];
  function createPhotoURL(blob) { const url = URL.createObjectURL(blob); liveUrls.push(url); return url; }
  function releaseURLs() { liveUrls.forEach(url => URL.revokeObjectURL(url)); liveUrls=[]; }
  function currentCover() { try { return Number(localStorage.getItem(COVER)) || null; } catch { return null; } }
  function setCover(id) { try { if (id === null) localStorage.removeItem(COVER); else localStorage.setItem(COVER,String(id)); return true; } catch { status.textContent='Cover preference could not be saved in this browser.'; return false; } }
  function emptyGallery() {
    const wrap = document.createElement('div');wrap.className='empty-gallery';
    const icon=document.createElement('span');icon.setAttribute('aria-hidden','true');icon.textContent='▧';
    const h=document.createElement('h3');h.textContent='Your school gallery starts here';
    const p=document.createElement('p');p.textContent='Choose photos in the photo manager below to bring this gallery to life.';
    const a=document.createElement('a');a.href='#manage';a.className='button dark';a.textContent='Add school photos →';
    wrap.append(icon,h,p,a);grid.append(wrap);
  }
  async function render() {
    releaseURLs();
    const photos = await allPhotos();
    photos.sort((a,b) => b.id-a.id);
    const coverId = currentCover();
    grid.replaceChildren();manageList.replaceChildren();
    const selected = photos.find(photo => photo.id === coverId);
    hero.style.backgroundImage = selected ? `url("${createPhotoURL(selected.blob)}")` : 'none';
    clearCover.hidden = !selected;
    if (!photos.length) { emptyGallery();return; }
    photos.forEach(photo => {
      const url = createPhotoURL(photo.blob);
      // Construct names and captions as text instead of injecting HTML.
      const item = document.createElement('figure');item.className='gallery-item';item.style.margin='0';
      const pic=document.createElement('img');pic.src=url;pic.alt=photo.name;pic.loading='lazy';
      const caption=document.createElement('figcaption');caption.className='gallery-caption';caption.textContent=photo.name;
      item.append(pic,caption);grid.append(item);
      const row=document.createElement('div');row.className='manage-photo';
      const thumb=document.createElement('img');thumb.src=url;thumb.alt='';
      const info=document.createElement('div');info.className='manage-photo-info';
      const title=document.createElement('strong');title.textContent=photo.name;title.title=photo.name;
      const sub=document.createElement('small');sub.textContent=photo.id===coverId ? 'Homepage cover' : 'Gallery photo';
      const actions=document.createElement('div');actions.className='photo-actions';
      const setButton=document.createElement('button');setButton.type='button';setButton.textContent=photo.id===coverId?'Cover selected':'Set as cover';setButton.disabled=photo.id===coverId;
      setButton.addEventListener('click',async()=>{if(setCover(photo.id)){await safeRender();status.textContent='Homepage cover updated.';}});
      const remove=document.createElement('button');remove.type='button';remove.className='remove';remove.textContent='Delete';
      remove.setAttribute('aria-label',`Delete ${photo.name}`);
      remove.addEventListener('click',async()=>{
        if (!window.confirm(`Delete “${photo.name}” from this device?`)) return;
        try { await deletePhoto(photo.id); if(currentCover()===photo.id) setCover(null); await safeRender();status.textContent='Photo deleted.'; }
        catch (error) { status.textContent=`Could not delete photo: ${error.message}`; }
      });
      actions.append(setButton,remove);info.append(title,sub,actions);row.append(thumb,info);manageList.append(row);
    });
  }
  async function safeRender(){try {await render();}catch(error){status.textContent=`Photo storage unavailable: ${error.message}`;}}
  async function upload(files) {
    const chosen=Array.from(files || []);
    if(!chosen.length) return;
    let added=0, skipped=0;
    status.textContent='Saving photos to this browser…';
    for(const file of chosen) {
      if(!TYPES.has(file.type) || file.size>MAX_BYTES || file.size===0){skipped++;continue;}
      try {await savePhoto(file);added++;}
      catch(error){status.textContent=`Storage error: ${error.message}`;break;}
    }
    await safeRender();
    status.textContent=`${added} photo${added===1?'':'s'} added.${skipped?` ${skipped} skipped (wrong type, empty or over 5 MB).`:''}`;
    input.value='';
  }
  input.addEventListener('change',event=>upload(event.target.files));
  const dropzone=document.getElementById('dropzone');
  ['dragenter','dragover'].forEach(name=>dropzone.addEventListener(name,event=>{event.preventDefault();dropzone.classList.add('dragging');}));
  ['dragleave','drop'].forEach(name=>dropzone.addEventListener(name,event=>{event.preventDefault();dropzone.classList.remove('dragging');}));
  dropzone.addEventListener('drop',event=>upload(event.dataTransfer.files));
  clearCover.addEventListener('click',async()=>{if(setCover(null)){await safeRender();status.textContent='Homepage cover removed.';}});
  window.addEventListener('pagehide',releaseURLs);
  safeRender();
})();
