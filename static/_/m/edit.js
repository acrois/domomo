import { diffTrees, findNodeByIdRecursive, getNodeId } from '../w/web.js';
import { fromDom } from 'https://esm.sh/hast-util-from-dom@5?bundle'
import { colorsMatch, cursorForColor, nextSize, parseCssColor, toHex } from './color.js';

const goodTags = ['SPAN', 'A', 'PRE', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'];
const incrTags = ['P', 'H6', 'H5', 'H4', 'H3', 'H2', 'H1'];
const editableClassNames = ['design-mode', 'selected', 'above', 'dropper', 'right', 'left', 'below'];

function getCurrentEditingElement() {
  const selection = window.getSelection();
  // Check if there is a selection or if the cursor is placed within some content
  if (!selection.rangeCount) return null; // No active selection

  const range = selection.getRangeAt(0); // Get the first range of the selection
  let element = range.startContainer;

  // If the starting container of the range is a text node, get its parent element
  if (element.nodeType === Node.TEXT_NODE) {
    element = element.parentNode;
  }

  return element;
}

const assignIds = (n) => {
  if (!('data' in n)) {
    n.data = {};
  }

  if ('properties' in n) {
    if ('dataId' in n.properties) {
      if (!n?.data?.id) {
        n.data.id = n.properties.dataId;
      }
      delete n.properties.dataId;
    }

    if ('className' in n.properties) {
      // strip editable classes
      n.properties.className = n.properties.className.filter(n => !editableClassNames.includes(n));

      if (!n.properties.className || n.properties.className.length === 0) {
        delete n.properties.className;
      }
    }

    if ('draggable' in n.properties) {
      delete n.properties.draggable;
    }

    if ('contentEditable' in n.properties) {
      delete n.properties.contentEditable;
    }
  }

  if (!n?.data?.id) {
    n.data.id = crypto.randomUUID();
  }

  n?.children?.map(assignIds);
  return n;
}

function selectElementContents(el) {
  var range = document.createRange();
  range.selectNodeContents(el);
  var sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

const toggleDesignMode = () => {
  document.designMode = document.designMode == 'on' ? 'off' : 'on';
  document.body.removeAttribute('data-cmd');
  document.querySelectorAll('[contenteditable]').forEach(c => c.removeAttribute('contentEditable'));

  if (document.designMode == 'off') {
    document.querySelectorAll('[class=selected]').forEach(c => c.classList.remove('selected'));
    document.body.classList.remove('design-mode');
  }
  else {
    document.body.classList.add('design-mode');
  }
};

// Rename a tag (change tag type). Ex, <div> -> <a>
const renameTag = (target, newNode) => {
  // copy attributes
  for (var i = 0; i < target.attributes.length; i++) {
    newNode.setAttribute(
      target.attributes[i].nodeName,
      target.attributes[i].nodeValue
    );
  }

  // move children. firstChild is a live API so we can 'while' on that
  while (target.firstChild) {
    newNode.appendChild(target.firstChild);
  }

  // copy in-line styles
  if (target.style.length > 0) {
    newNode.style.cssText = target.style.cssText;
  }

  if (target.contentEditable !== undefined) {
    newNode.contentEditable = target.contentEditable;
  }

  return target.parentNode.replaceChild(newNode, target);
}

// generic event listener
const target = document;

for (const key in target) {
  if (/^on/.test(key)) {
    const eventType = key.substr(2);

    if (eventType == 'pointermove' || eventType == 'pointerrawupdate' || eventType == 'mousemove') {
      continue;
    }

    console.log('bind', eventType);
    target.addEventListener(eventType, (e) => {
      // console.log(e.type, e.type, e);
    });
  }
}

// editor event listeners
document.addEventListener('pointerover', e => {
  // console.log(e.type, e.target);
  if (!['HTML', 'BODY'].includes(e.target.tagName) && (
    document.designMode == 'on'
    || e.shiftKey
  )) {
    e.target.classList.add('selected');
    e.target.draggable = true;
  }
}, true);

document.addEventListener('keydown', e => {
  // console.log(e);
  if (!['HTML', 'BODY'].includes(e.target.tagName) && e.shiftKey) {
    e.target.classList.add('selected');
    e.target.draggable = true;
  }

  const tgt = e.target.tagName == 'BODY' ? getCurrentEditingElement() : e.target;

  if (e.ctrlKey && e.shiftKey && e.key != 'V') {
    // Disallow CTRL+SHIFT browser default shortcut
    // Explicit allow CTRL+SHIFT+V (paste without formatting)
    e.preventDefault();
  }

  // allow CTRL+SHIFT+ENTER on acceptable tags
  if (e.key === 'Enter'
    && !e.ctrlKey
    && !e.shiftKey
    && goodTags.includes(tgt.tagName)
  ) {
    // console.log('good tags');
    if (tgt.hasAttribute('contentEditable')) {
      e.preventDefault();
      if (tgt.tagName == 'PRE') {
        const selection = window.getSelection();
        const range = selection.getRangeAt(0);
        console.log(selection, range);
        // range.insertNode(br);
        // range.setStartAfter(br);
        // selection.removeAllRanges();
        // selection.addRange(range);
      }
      else {
        tgt.removeAttribute('contentEditable');
      }
    }
    // different behavior for designMode than with contentEditable
    else if (document.designMode == 'on') {
      // if (tgt.tagName != 'P') {
      e.preventDefault();
      // }

      let t = null;

      const newParagraph = document.createElement('p');
      newParagraph.innerHTML = '<br/>';

      if (tgt.parentNode.tagName == 'P') {
        t = tgt.parentNode.insertAdjacentElement('afterend', newParagraph);
      }
      else {
        t = tgt.insertAdjacentElement('afterend', newParagraph);
      }
      // console.log(t, newParagraph);
      selectElementContents(newParagraph);

      // TODO find selection area and insert paragraph cleanly
      console.log('designer', tgt);

      if (tgt.tagName == 'PRE') {
        e.stopImmediatePropagation();
      }
    }
  }
}, true);

document.addEventListener('keyup', e => {
  if (!['HTML', 'BODY'].includes(e.target.tagName) && e.shiftKey) {
    e.target.classList.remove('selected');
    e.target.removeAttribute('draggable');
  }

  const tgt = e.target.tagName == 'BODY' ? getCurrentEditingElement() : e.target;

  if (e.ctrlKey && e.shiftKey) {
    // console.log(tgt);
    if (incrTags.includes(tgt.tagName)) {
      e.preventDefault();
      // console.log(tgt.tagName, e.keyCode, e.code, e.key);
      const curIdx = incrTags.indexOf(tgt.tagName);
      const upOrDown = e.code == 'Equal'
        ? 1
        : e.code == 'Minus'
          ? -1 : 0
        ;
      const fixedKey = (55 - e.keyCode);
      const newIdx = (upOrDown === 0 ? fixedKey : curIdx + upOrDown);
      const nextIdx = Math.max(
        Math.min(
          newIdx,
          incrTags.length - 1
        ),
        0
      );
      const nextTag = incrTags[nextIdx];
      // console.log(upOrDown, fixedKey, newIdx, curIdx, nextTag, nextIdx)

      if (nextTag != tgt.tagName) {
        const newElement = document.createElement(nextTag);
        renameTag(tgt, newElement);

        if (document.designMode == 'on') {
          // use selection API
          selectElementContents(newElement);
        }
        else if (newElement.isContentEditable) {
          newElement.focus();
        }
      }
    }
  }
}, true);

document.addEventListener('keyup', e => {
  const when = new Date().getTime();
  // console.log(e);
  if (e.keyCode == 17) {
    if (document.body.hasAttribute('data-cmd')) {
      const lastTimeRaw = +document.body.getAttribute('data-cmd');
      const lastTime = new Date(lastTimeRaw).getTime();
      const delta = when - lastTime;
      // console.log(when, lastTimeRaw, lastTime, delta);
      if (delta > 250) {
        document.body.removeAttribute('data-cmd');
      }
    }

    if (!document.body.hasAttribute('data-cmd')) {
      document.body.setAttribute('data-cmd', when + '')
    }
    else {
      toggleDesignMode();
    }
  }
}, true);

document.addEventListener('click', e => {
  if (document.designMode == 'off') {
    document.querySelectorAll('[contenteditable]').forEach(c => {
      if (e.target !== c) {
        c.removeAttribute('contentEditable');
      }
    })
    console.log(e);
  }
  // if (e.ctrlKey) {
  //   // e.target.parent.contentEditable = true;
  //   e.target.contentEditable = true;
  //   e.target.focus();
  // }
});

document.addEventListener('click', e => {
  if (document.designMode == 'on') {
    console.log(e);
  }
}, true);

document.addEventListener('dblclick', e => {
  if (document.designMode == 'off' && e.target.tagName !== 'HTML') {

    if (goodTags.includes(e.target.tagName)) {
      e.target.contentEditable = true;
      e.target.focus();
    }
  }
});

document.addEventListener('pointerout', e => {
  // console.log(e.type, e.target);
  e.target.classList.remove('selected');
  e.target.removeAttribute('draggable');
}, true);

const directions = ['left', 'right', 'above', 'below'];
const dragDropTarget = (e) => {
  const rect = e.target.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const horizontalThreshold = rect.width / 2;
  const verticalThreshold = rect.height / 2;

  if (x < horizontalThreshold && x < y && x < (rect.height - y)) {
    return 'left';
  } else if (x >= horizontalThreshold && (rect.width - x) < y && (rect.width - x) < (rect.height - y)) {
    return 'right';
  } else if (y < verticalThreshold && y < x && y < (rect.width - x)) {
    return 'above';
  } else if (y >= verticalThreshold && (rect.height - y) < x && (rect.height - y) < (rect.width - x)) {
    return 'below';
  }

  return 'inside';
}

document.addEventListener('dragenter', e => {
  event.dataTransfer.dropEffect = "move";
}, true);

document.addEventListener('dragstart', e => {
  if (!['HTML', 'BODY'].includes(e.target.tagName) && (
    document.designMode == 'on'
    || e.shiftKey
  )) {
    event.dataTransfer.effectAllowed = "copyMove";

    if (!e.target.dataset.id) {
      e.target.dataset.id = crypto.randomUUID();
    }

    e.dataTransfer.setData('text/plain', e.target.dataset.id);
    e.dataTransfer.setDragImage(e.target, 10, 10);
  }
}, true);

document.addEventListener('dragover', e => {
  e.preventDefault();
  const targetDirection = dragDropTarget(e);
  const canMoveTo = !['BODY', 'HTML'].includes(e.target.tagName);
  let removeDirections = directions;
  e.dataTransfer.dropEffect = canMoveTo ? 'move' : 'none';

  if (canMoveTo) {
    e.target.classList.add('dropper', targetDirection);
    removeDirections = directions.filter(v => v !== targetDirection ? v : undefined)
    // console.log(targetDirection);
  }

  document.querySelectorAll('.dropper').forEach(c => {
    if (e.target !== c) {
      c.classList.remove('dropper', ...directions);
    }
    else {
      c.classList.remove(...removeDirections);
    }
  })
}, true);

document.addEventListener('drop', e => {
  e.preventDefault();
  const d = e.dataTransfer.getData('text/plain');

  if (e.target
    && !['BODY', 'HTML'].includes(e.target.tagName)
  ) {
    const dragElement = document.querySelector(`[data-id="${d}"]`);

    if (dragElement != e.target) {
      const targetDirection = dragDropTarget(e);
      let position = 'afterend';

      switch (targetDirection) {
        case 'above':
          position = 'beforebegin';
          break;
        case 'below':
          position = 'afterend';
          break;
        case 'left':
          position = 'afterbegin';
          break;
        case 'right':
          position = 'beforeend';
          // e.target.appendChild(dragElement);
          break;
      }

      if (dragElement) {
        dragElement.removeAttribute('draggable');
        e.target.insertAdjacentElement(position, dragElement)
      }
      else {
        // if empty, replace?
        // e.target.append(d);
        e.target.insertAdjacentHTML(position, d)
      }
    }
  }

  document.querySelectorAll('.dropper').forEach(c => c.classList.remove('dropper', ...directions))
}, true);

let original = null;

const serverMutate = async () => {
  if (original) {
    const d = diffTrees(original, window.esd);
    console.log('diff to server', d, original, window.esd);

    if (d.length > 0) {
      original = undefined;
      await fetch('/!', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(d),
      }).then(f => {
        console.log(f)
      }, r => {
        console.error(r);
      });
    }
  }
}

const debounce = (func, timeout = 300) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => { func.apply(this, args); }, timeout);
  }
}

const debouncedServerMutate = debounce(serverMutate, 2500);

const mutation = (mutationList, observer) => {
  const changeset = crypto.randomUUID();

  console.groupCollapsed(changeset);

  for (const mutation of mutationList) {
    const parentId = mutation?.target?.dataset?.id;
    console.log('mutation', mutation.type, mutation.target, mutation);

    // look up target (parent) uuid in tree
    const parent = findNodeByIdRecursive(window.esd.children, parentId);
    const nextSiblingTreePos = mutation.nextSibling !== null ? parent?.children?.findIndex(e => getNodeId(e) === mutation.nextSibling?.dataset?.id) : undefined;
    const previousSiblingTreePos = mutation.previousSibling !== null ? parent?.children?.findIndex(e => getNodeId(e) === mutation.previousSibling?.dataset?.id) : undefined;
    console.log('parent', parentId, parent, nextSiblingTreePos, previousSiblingTreePos);

    if (mutation.type === 'attributes') {
      if (mutation.attributeName === 'data-cmd' || mutation.attributeName === 'data-id') {
        // ignore body super design trigger and guid encoding
        continue;
      }

      if (mutation.attributeName === 'draggable' || mutation.attributeName === 'contenteditable') {
        // ignore editing attributes
        continue;
      }

      if (mutation.attributeName === 'class') {
        if (
          editableClassNames.includes(mutation.oldValue)
        ) {
          // ignore JS-styling / editing
          continue;
        }

        const classListWithoutEditables = mutation.target.classList.values().filter(v => !editableClassNames.includes(v)).toArray();

        if (
          // (mutation.oldValue === null || mutation.oldValue === undefined || mutation.oldValue === '') &&
          classListWithoutEditables.length == 0
        ) {
          // console.log(mutation.target.classList);
          // ignore selected class style
          continue;
        }

        console.log('classList', classListWithoutEditables);
        parent.properties['classList'] = classListWithoutEditables;
      }
      else {
        // diff other attributes
        console.log('attributes', parent, mutation.target.attributes);
        const v = mutation.target.attributes.getNamedValue(mutation.attributeName);
        parent.properties[mutation.attributeName] = v;
      }
    }
    else if (mutation.type === 'childList') {
      // console.log(mutation?.target?.tagName, mutation.addedNodes.length, mutation.removedNodes.length);

      if (
        mutation?.target?.tagName === 'HTML'
        && mutation.addedNodes.length === 1
        && mutation.removedNodes.length === 1
      ) {
        // ignore complete replacements of the document
        continue;
      }

      if (mutation.removedNodes) {
        original = original ?? structuredClone(window.esd);
        const mrv = mutation.removedNodes.values();

        for (const value of mrv) {
          console.log('remove', value);

          // #text node
          if (value.nodeType === 3) {
            // let pos = 0;

            // if (nextSiblingTreePos) {
            //   pos = nextSiblingTreePos - 1
            // }
            // else if (previousSiblingTreePos) {
            //   pos = previousSiblingTreePos + 1
            // }
            const pos = !nextSiblingTreePos && !previousSiblingTreePos ? 0 : nextSiblingTreePos ? nextSiblingTreePos : previousSiblingTreePos + 1;
            const del = parent.children.splice(pos, 1);
            console.log('text', pos, del, parent.children);
          }
          else {
            const child = findNodeByIdRecursive(parent.children, value.dataset.id);

            // remove node from parent's children, adjusting the other's positions.
            parent.children = parent.children.filter(i => getNodeId(i) !== child.data.id);
            console.log('other', child, parent.children);
          }
        }
      }

      if (mutation.addedNodes) {
        original = original ?? structuredClone(window.esd);
        const mav = mutation.addedNodes.values();

        for (const value of mav) {
          // check if a child exists
          let child = null;

          if (value?.dataset?.id) {
            child = findNodeByIdRecursive(parent.children, value.dataset.id);
          }

          // // nextSibling == null when at the end
          // const position = mutation.nextSibling === null
          //   ? parent.children.length
          //   // previousSibling == null when at the start
          //   : mutation.previousSibling === null
          //     ? 0
          //     // when in between two elements
          //     // nextSibling != null && previousSibling != null
          //     : parent.children.findIndex(e => getNodeId(e) === mutation.previousSibling?.dataset?.id) + 1
          const pos = !nextSiblingTreePos && !previousSiblingTreePos ? 0 : nextSiblingTreePos ? nextSiblingTreePos : previousSiblingTreePos;

          console.log('create', child, value, pos);

          const callback = (domNode, hastNode) => {
            if (!('data' in hastNode)) {
              hastNode.data = {};
            }

            if (!hastNode?.data?.id) {
              hastNode.data.id = crypto.randomUUID();
            }

            if (hastNode.type === 'element') {
              domNode.dataset.id = hastNode.data.id;
            }

            // console.log(hastNode, domNode);
          };
          const v = assignIds(fromDom(value, {
            afterTransform: callback,
          }));
          // console.debug(parent, child, position, v);

          // add node to parent's children, adjusting the other's positions.
          parent.children.splice(pos, 0, v)
          console.log('inserted', v, pos, parent.children);
        }
      }
    }
    else if (mutation.type === 'characterData') {
      original = original ?? structuredClone(window.esd);

      const parentNode = mutation.target.parentNode;

      if (!parentNode) {
        console.log(parentNode, mutation.target);
        continue;
      }

      // console.log(parentNode);
      const parentId = parentNode.dataset.id;
      const value = mutation.target.nodeValue;
      console.log('update', parentId, value, parentNode);
      // look up target (parent) uuid in tree
      const parent = findNodeByIdRecursive(window.esd.children, parentId);
      const nsIdx = Array.prototype.indexOf.call(parentNode.childNodes, mutation.target);
      const child = parent.children[nsIdx];
      child.value = value;
      // console.log(parent, child)
    }
  }

  if (original) {
    const d = diffTrees(original, window.esd);
    console.log('diff from client', changeset, d, original, window.esd);

    if (d.length > 0) {
      debouncedServerMutate();
    }
  }

  console.groupEnd();
};

const observer = new MutationObserver(mutation);
observer.observe(document, {
  attributes: true,
  childList: true,
  subtree: true,
  characterData: true,
  attributeOldValue: true,
  characterDataOldValue: true,
});
//observer.disconnect();

// --- keyboard-first color targeting and resize (designMode) ---
let colorMode = false;
let colorTargetHex = null;
let colorApplyTo = "background";
let resizeMode = false;

const hoverEl = { current: null };
document.addEventListener("pointerover", (e) => {
  hoverEl.current = e.target;
  if (colorMode && colorTargetHex) outlineMatches(colorTargetHex);
}, true);

const outlineMatches = (hex) => {
  document.querySelectorAll(".color-match").forEach((el) => el.classList.remove("color-match"));
  document.documentElement.style.setProperty("--domomo-color-target", hex);
  document.body.querySelectorAll("*").forEach((el) => {
    const cs = getComputedStyle(el);
    if (colorsMatch(cs.color, hex) || colorsMatch(cs.backgroundColor, hex)) {
      el.classList.add("color-match");
    }
  });
};

const sampleFrom = (el) => {
  if (!el || el === document.documentElement) return null;
  const cs = getComputedStyle(el);
  const bg = parseCssColor(cs.backgroundColor);
  const fg = parseCssColor(cs.color);
  const parsed = bg ?? fg;
  if (!parsed) return null;
  colorApplyTo = bg ? "background" : "color";
  return toHex(parsed);
};

const exitColorMode = () => {
  colorMode = false;
  document.body.style.cursor = "";
  document.querySelectorAll(".color-match").forEach((el) => el.classList.remove("color-match"));
  document.getElementById("domomo-color-popover")?.remove();
};

const applyHexToMatches = (hex) => {
  document.querySelectorAll(".color-match").forEach((el) => {
    if (colorApplyTo === "background") el.style.backgroundColor = hex;
    else el.style.color = hex;
  });
};

const showColorPopover = (hex) => {
  document.getElementById("domomo-color-popover")?.remove();
  const box = document.createElement("form");
  box.id = "domomo-color-popover";
  box.className = "color-popover";
  box.innerHTML =
    `<label>hex <input name="hex" value="${hex}" size="8" /></label>` +
    `<input name="wheel" type="color" value="${hex.length === 7 ? hex : "#888888"}" />` +
    `<button type="button" name="drop">eyedropper</button>` +
    `<button type="submit">apply</button>`;
  box.addEventListener("submit", (e) => {
    e.preventDefault();
    const next = box.hex.value.trim();
    if (parseCssColor(next)) {
      colorTargetHex = toHex(parseCssColor(next));
      outlineMatches(colorTargetHex);
      applyHexToMatches(colorTargetHex);
    }
    exitColorMode();
  });
  box.wheel.addEventListener("input", () => {
    box.hex.value = box.wheel.value;
    colorTargetHex = box.wheel.value;
    outlineMatches(colorTargetHex);
  });
  box.drop.addEventListener("click", async () => {
    if (window.EyeDropper) {
      try {
        const result = await new window.EyeDropper().open();
        box.hex.value = result.sRGBHex;
        box.wheel.value = result.sRGBHex;
        colorTargetHex = result.sRGBHex;
        outlineMatches(colorTargetHex);
      } catch {
        /* user cancelled */
      }
    }
  });
  document.body.appendChild(box);
  box.hex.focus();
};

document.addEventListener("keydown", (e) => {
  if (document.designMode !== "on") return;
  if (e.target && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;

  if (e.key === "Escape") {
    exitColorMode();
    resizeMode = false;
    document.body.classList.remove("resize-mode");
    return;
  }

  if (e.key === "c" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    if (e.shiftKey) {
      if (!colorTargetHex) colorTargetHex = sampleFrom(hoverEl.current) ?? "#888888";
      showColorPopover(colorTargetHex);
      return;
    }
    colorMode = true;
    colorTargetHex = sampleFrom(hoverEl.current) ?? sampleFrom(getCurrentEditingElement());
    if (colorTargetHex) {
      document.body.style.cursor = cursorForColor(colorTargetHex);
      outlineMatches(colorTargetHex);
    }
    return;
  }

  if (e.key === "Enter" && colorMode && colorTargetHex) {
    e.preventDefault();
    showColorPopover(colorTargetHex);
    return;
  }

  if (e.key === "r" && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    e.preventDefault();
    resizeMode = !resizeMode;
    document.body.classList.toggle("resize-mode", resizeMode);
    return;
  }

  if (resizeMode && e.key.startsWith("Arrow")) {
    e.preventDefault();
    const el = document.querySelector(".selected") || getCurrentEditingElement();
    if (!el || el === document.body) return;
    const cs = getComputedStyle(el);
    const fine = e.shiftKey;
    if (e.key === "ArrowRight") el.style.width = `${nextSize(cs.width, "grow", fine)}px`;
    if (e.key === "ArrowLeft") el.style.width = `${nextSize(cs.width, "shrink", fine)}px`;
    if (e.key === "ArrowDown") el.style.height = `${nextSize(cs.height, "grow", fine)}px`;
    if (e.key === "ArrowUp") el.style.height = `${nextSize(cs.height, "shrink", fine)}px`;
  }
}, true);

