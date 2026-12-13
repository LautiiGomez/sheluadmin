// Autenticación con Supabase Auth: registro, ingreso, sesión y salida.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};
  var config = global.PanelConfig || {};

  var url = String(config.supabaseUrl || '').trim();
  var clave = String(config.supabaseAnonKey || '').trim();
  var configurado = /^https?:\/\//.test(url)
    && url.indexOf('PEGAR_') !== 0
    && clave.length > 30
    && clave.indexOf('PEGAR_') !== 0;

  var cliente = null;
  if (configurado && global.supabase && typeof global.supabase.createClient === 'function') {
    cliente = global.supabase.createClient(url, clave);
  }

  function sesion() {
    if (!cliente) {
      return Promise.resolve(null);
    }
    return cliente.auth.getSession().then(function (resultado) {
      return (resultado.data && resultado.data.session) || null;
    });
  }

  function iniciarSesion(correo, contrasena) {
    if (!cliente) {
      return Promise.resolve({ data: null, error: { message: 'Supabase no está configurado.' } });
    }
    return cliente.auth.signInWithPassword({ email: correo, password: contrasena });
  }

  function registrar(correo, contrasena) {
    if (!cliente) {
      return Promise.resolve({ data: null, error: { message: 'Supabase no está configurado.' } });
    }
    return cliente.auth.signUp({ email: correo, password: contrasena });
  }

  function limpiarSesionLocal() {
    try {
      var clave = cliente && cliente.auth && cliente.auth.storageKey;
      if (clave) {
        global.localStorage.removeItem(clave);
        global.localStorage.removeItem(clave + '-code-verifier');
      }
    } catch (error) {
      // Sin acceso al almacenamiento: la redirección a index.html igual ocurre.
    }
  }

  function salir() {
    if (!cliente) {
      return Promise.resolve();
    }
    return cliente.auth.signOut().then(function (resultado) {
      if (resultado && resultado.error) {
        // Si falla el cierre en el servidor, se borra la sesión local.
        limpiarSesionLocal();
        return { error: null };
      }
      return resultado;
    }, function () {
      limpiarSesionLocal();
      return { error: null };
    });
  }

  function alCambiarSesion(manejador) {
    if (!cliente) {
      return function () {};
    }
    var suscripcion = cliente.auth.onAuthStateChange(function (evento, sesionNueva) {
      manejador(evento, sesionNueva);
    });
    return function () {
      if (suscripcion && suscripcion.data && suscripcion.data.subscription) {
        suscripcion.data.subscription.unsubscribe();
      }
    };
  }

  Panel.auth = {
    configurado: configurado && !!cliente,
    cliente: cliente,
    sesion: sesion,
    iniciarSesion: iniciarSesion,
    registrar: registrar,
    salir: salir,
    alCambiarSesion: alCambiarSesion
  };
})(window);
