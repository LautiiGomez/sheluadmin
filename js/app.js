// Panel protegido: control de sesión y navegación entre secciones.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};
  var SECCIONES = ['inicio', 'calendario', 'pendientes', 'prospectos', 'resumen', 'perfil'];
  var TITULOS = {
    inicio: 'Inicio',
    calendario: 'Calendario',
    pendientes: 'Pendientes',
    prospectos: 'Prospectos',
    resumen: 'Resumen',
    perfil: 'Mi perfil'
  };
  var enlaces = {};
  var secciones = {};
  var sesionActual = null;

  function quitarCargando() {
    document.body.classList.remove('cargando');
  }

  function iniciarModulo(nombre) {
    var modulo = Panel[nombre];
    if (modulo && typeof modulo.iniciar === 'function') {
      modulo.iniciar(sesionActual);
    }
  }

  function mostrarAviso(texto) {
    var aviso = document.getElementById('aviso-panel');
    aviso.textContent = texto;
    aviso.hidden = false;
    document.getElementById('contenido').hidden = true;
  }

  function seccionActual() {
    var nombre = (global.location.hash || '').replace('#', '');
    return SECCIONES.indexOf(nombre) === -1 ? 'inicio' : nombre;
  }

  function mostrarSeccion(nombre) {
    SECCIONES.forEach(function (seccion) {
      secciones[seccion].hidden = seccion !== nombre;
      if (!enlaces[seccion]) {
        return;
      }
      if (seccion === nombre) {
        enlaces[seccion].setAttribute('aria-current', 'page');
      } else {
        enlaces[seccion].removeAttribute('aria-current');
      }
    });
    document.title = TITULOS[nombre] + ' · Panel de la agencia';
    iniciarModulo(nombre);
  }

  function iniciar(sesion) {
    quitarCargando();
    sesionActual = sesion;

    var usuario = document.getElementById('usuario');
    usuario.textContent = (sesion.user && sesion.user.email) || '';
    usuario.title = usuario.textContent;

    if (Panel.tareas && typeof Panel.tareas.iniciar === 'function') {
      Panel.tareas.iniciar(sesion);
    }

    SECCIONES.forEach(function (nombre) {
      secciones[nombre] = document.getElementById(nombre);
      enlaces[nombre] = document.querySelector('.navegacion a[href="#' + nombre + '"]');
    });

    if (SECCIONES.indexOf((global.location.hash || '').replace('#', '')) === -1) {
      global.history.replaceState(null, '', '#inicio');
    }
    mostrarSeccion(seccionActual());

    global.addEventListener('hashchange', function () {
      mostrarSeccion(seccionActual());
    });

    var botonSalir = document.getElementById('boton-salir');
    botonSalir.addEventListener('click', function () {
      botonSalir.disabled = true;
      Panel.auth.salir().then(function () {
        global.location.replace('index.html');
      }, function () {
        global.location.replace('index.html');
      });
    });

    Panel.auth.alCambiarSesion(function (evento, sesionNueva) {
      if (evento === 'SIGNED_OUT' || !sesionNueva) {
        global.location.replace('index.html');
      }
    });

    if (Panel.perfil && typeof Panel.perfil.iniciar === 'function') {
      Panel.perfil.iniciar(sesion);
    }
  }

  if (!Panel.auth || !Panel.auth.configurado) {
    quitarCargando();
    mostrarAviso('Falta configurar Supabase en js/config.js (URL y clave pública).');
    return;
  }

  Panel.auth.sesion().then(function (sesion) {
    if (!sesion) {
      global.location.replace('index.html');
      return;
    }
    iniciar(sesion);
  }).catch(function () {
    global.location.replace('index.html');
  });
})(window);
