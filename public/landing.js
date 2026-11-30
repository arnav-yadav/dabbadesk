// Landing page: send an installed app straight to the app, and show the video link once it has an address.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) location.replace('/app' + location.search + location.hash);
const video = document.getElementById('video');
if (video && video.getAttribute('href') !== '#') video.hidden = false;
