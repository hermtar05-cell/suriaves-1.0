function showSection(sectionId, element) {
  // 1. Ocultar todas las secciones
  const sections = document.querySelectorAll('.view-section');
  sections.forEach(sec => sec.classList.remove('active'));

  // 2. Quitar clase active de todas las opciones del menú
  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach(item => item.classList.remove('active'));

  // 3. Mostrar la sección seleccionada y activar la opción del menú
  const targetSection = document.getElementById('sec-' + sectionId);
  if (targetSection) {
    targetSection.classList.add('active');
  }

  if (element) {
    element.classList.add('active');
  }
}

// Auxiliar para botones de accesos rápidos
function triggerNav(sectionId) {
  const items = document.querySelectorAll('.nav-item');
  items.forEach(item => {
    const clickAttr = item.getAttribute('onclick');
    if (clickAttr && clickAttr.includes(sectionId)) {
      showSection(sectionId, item);
    }
  });
}