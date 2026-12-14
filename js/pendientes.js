// Pendientes: tareas sin horario o en espera, con acceso para programarlas.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};

  var ESTADOS = {
    pendiente: 'Pendiente',
    'en curso': 'En curso',
    'en espera': 'En espera',
    hecho: 'Hecho'
  };

  var iniciado = false;
  var mensaje;
  var lista;
  var botonNueva;

  function dosDigitos(numero) {
    return (numero < 10 ? '0' : '') + numero;
  }

  function horaDe(iso) {
    var fecha = new Date(iso);
    return dosDigitos(fecha.getHours()) + ':' + dosDigitos(fecha.getMinutes());
  }

  function fechaCorta(valor) {
    if (!valor) {
      return '';
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      var partes = valor.split('-');
      return partes[2] + '/' + partes[1];
    }
    var fecha = new Date(valor);
    return dosDigitos(fecha.getDate()) + '/' + dosDigitos(fecha.getMonth() + 1);
  }

  function chipResponsable(id) {
    var perfil = Panel.tareas.perfilDe(id);
    var chip = document.createElement('span');
    chip.className = 'chip';

    var color = document.createElement('span');
    color.className = 'chip__color';
    color.style.backgroundColor = (perfil && perfil.color) || '#5b6470';
    color.setAttribute('aria-hidden', 'true');

    var nombre = document.createElement('span');
    nombre.textContent = (perfil && perfil.nombre) || 'Sin perfil';

    chip.appendChild(color);
    chip.appendChild(nombre);
    return chip;
  }

  function badgeEstado(estado) {
    var badge = document.createElement('span');
    badge.className = 'estado estado--' + String(estado).replace(/\s+/g, '-');
    badge.textContent = ESTADOS[estado] || estado;
    return badge;
  }

  function metaDe(tarea) {
    var partes = [];
    if (tarea.inicio && tarea.fin) {
      partes.push(horaDe(tarea.inicio) + '–' + horaDe(tarea.fin));
    } else if (tarea.inicio) {
      partes.push(horaDe(tarea.inicio));
    } else {
      partes.push('Sin horario');
    }
    partes.push(tarea.area);
    if (tarea.proximo_seguimiento) {
      partes.push('Seguimiento ' + fechaCorta(tarea.proximo_seguimiento));
    }
    return partes.join(' · ');
  }

  function crearFila(tarea) {
    var fila = document.createElement('li');
    fila.className = 'fila-tarea';

    var boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'fila-tarea__principal';
    boton.setAttribute('data-tarea', tarea.id);

    var titulo = document.createElement('span');
    titulo.className = 'fila-tarea__titulo';
    titulo.textContent = tarea.titulo;

    var detalle = document.createElement('span');
    detalle.className = 'fila-tarea__meta';
    detalle.textContent = metaDe(tarea);

    var pie = document.createElement('span');
    pie.className = 'fila-tarea__pie';

    (tarea.responsables || []).forEach(function (id) {
      pie.appendChild(chipResponsable(id));
    });
    if (Panel.tareas.esRepetida(tarea)) {
      pie.appendChild(Panel.tareas.marcaRepeticion());
    }
    pie.appendChild(badgeEstado(tarea.estado));

    boton.appendChild(titulo);
    boton.appendChild(detalle);
    boton.appendChild(pie);
    fila.appendChild(boton);

    if (!tarea.inicio || !tarea.fin) {
      var programar = document.createElement('button');
      programar.type = 'button';
      programar.className = 'boton boton--secundario boton--chico fila-tarea__accion';
      programar.textContent = 'Programar';
      programar.setAttribute('data-programar', tarea.id);
      fila.appendChild(programar);
    }

    return fila;
  }

  function render(datos) {
    if (datos.error) {
      mensaje.textContent = datos.error;
      mensaje.hidden = false;
      return;
    }
    mensaje.textContent = '';
    mensaje.hidden = true;

    var pendientes = (datos.tareas || []).filter(function (tarea) {
      return tarea.estado !== 'hecho' &&
        (!tarea.inicio || !tarea.fin || tarea.estado === 'en espera');
    }).sort(function (a, b) {
      var seguimientoA = a.proximo_seguimiento || '9999-12-31';
      var seguimientoB = b.proximo_seguimiento || '9999-12-31';
      if (seguimientoA !== seguimientoB) {
        return seguimientoA < seguimientoB ? -1 : 1;
      }
      return String(a.titulo).localeCompare(String(b.titulo), 'es');
    });

    lista.innerHTML = '';
    if (!pendientes.length) {
      var vacia = document.createElement('li');
      vacia.className = 'lista-vacia';
      vacia.textContent = 'No hay tareas pendientes.';
      lista.appendChild(vacia);
      return;
    }

    pendientes.forEach(function (tarea) {
      lista.appendChild(crearFila(tarea));
    });
  }

  function abrirTarea(id) {
    var tarea = Panel.tareas.buscar(id);
    if (tarea) {
      Panel.tareas.abrir(tarea);
    }
  }

  function programarTarea(id) {
    var tarea = Panel.tareas.buscar(id);
    if (tarea) {
      Panel.tareas.abrir(tarea, { programar: true });
    }
  }

  function iniciar(sesion) {
    if (!Panel.tareas) {
      return;
    }
    if (iniciado) {
      Panel.tareas.recargar();
      return;
    }

    mensaje = document.getElementById('pendientes-mensaje');
    lista = document.getElementById('pendientes-lista');
    botonNueva = document.getElementById('pendientes-nueva');

    if (!mensaje || !lista || !botonNueva) {
      return;
    }

    lista.addEventListener('click', function (evento) {
      var programar = evento.target.closest('[data-programar]');
      if (programar) {
        programarTarea(programar.getAttribute('data-programar'));
        return;
      }
      var abrir = evento.target.closest('[data-tarea]');
      if (abrir) {
        abrirTarea(abrir.getAttribute('data-tarea'));
      }
    });

    botonNueva.addEventListener('click', function () {
      Panel.tareas.abrirNueva();
    });

    Panel.tareas.iniciar(sesion);
    Panel.tareas.alCambiar(render);
    iniciado = true;
  }

  Panel.pendientes = { iniciar: iniciar };
})(window);
