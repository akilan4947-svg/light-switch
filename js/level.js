(function (global) {
  'use strict';

  // Logical map dimensions: 800 x 600
  const WORLD = {
    width: 800,
    height: 600,
    wallThickness: 16,
  };

  const ROOMS = [
    { id: 'living', name: 'Living Room', x: 24, y: 24, w: 360, h: 280, floor: 'wood' },
    { id: 'office', name: 'Study', x: 400, y: 24, w: 376, h: 280, floor: 'carpet' },
    { id: 'hall', name: 'Hallway', x: 24, y: 320, w: 752, h: 96, floor: 'tile' },
    { id: 'kitchen', name: 'Kitchen', x: 24, y: 432, w: 360, h: 144, floor: 'checker' },
    { id: 'storage', name: 'Vault Room', x: 400, y: 432, w: 376, h: 144, floor: 'stone' },
  ];

  // Solid walls (outer boundary + interior dividers with doorways)
  const WALLS = [
    // Outer perimeter
    { x: 8, y: 8, w: 784, h: 16 },
    { x: 8, y: 576, w: 784, h: 16 },
    { x: 8, y: 24, w: 16, h: 552 },
    { x: 776, y: 24, w: 16, h: 552 },

    // Divider between Living Room and Study (with doorway gap y: 120..192)
    { x: 384, y: 24, w: 16, h: 96 },
    { x: 384, y: 192, w: 16, h: 112 },

    // Divider between top rooms and Hallway (doorways at x: 160..240 and x: 540..620)
    { x: 24, y: 304, w: 136, h: 16 },
    { x: 240, y: 304, w: 300, h: 16 },
    { x: 620, y: 304, w: 156, h: 16 },

    // Divider between Hallway and bottom rooms (doorways at x: 160..240 and x: 540..620)
    { x: 24, y: 416, w: 136, h: 16 },
    { x: 240, y: 416, w: 300, h: 16 },
    { x: 620, y: 416, w: 156, h: 16 },

    // Divider between Kitchen and Vault Room (solid)
    { x: 384, y: 432, w: 16, h: 144 },
  ];

  const FURNITURE = [
    // Living Room
    { id: 'rug', type: 'rug', x: 96, y: 112, w: 196, h: 124, solid: false, color: '#4c1d3d' },
    { id: 'sofa', type: 'sofa', x: 76, y: 58, w: 160, h: 46, solid: true, color: '#3b4a62' },
    { id: 'coffee', type: 'table', x: 126, y: 136, w: 112, h: 52, solid: true, color: '#6b4f3a' },
    { id: 'armchair', type: 'chair', x: 292, y: 128, w: 50, h: 50, solid: true, color: '#43556e' },
    { id: 'plant1', type: 'plant', x: 332, y: 44, w: 36, h: 36, solid: true, color: '#1f6f50' },

    // Study / Office
    { id: 'desk', type: 'desk', x: 520, y: 66, w: 156, h: 58, solid: true, color: '#5c4033' },
    { id: 'deskChair', type: 'chair', x: 576, y: 136, w: 44, h: 44, solid: true, color: '#334155' },
    { id: 'bookshelf', type: 'bookshelf', x: 726, y: 54, w: 40, h: 180, solid: true, color: '#4a3525' },
    { id: 'plant2', type: 'plant', x: 422, y: 44, w: 34, h: 34, solid: true, color: '#1f6f50' },

    // Hallway
    { id: 'console', type: 'table', x: 320, y: 340, w: 160, h: 28, solid: true, color: '#5a4332' },

    // Kitchen
    { id: 'counter', type: 'counter', x: 40, y: 516, w: 220, h: 48, solid: true, color: '#475569' },
    { id: 'island', type: 'table', x: 130, y: 454, w: 120, h: 38, solid: true, color: '#64748b' },
    { id: 'fridge', type: 'appliance', x: 318, y: 506, w: 52, h: 56, solid: true, color: '#94a3b8' },

    // Vault Room
    { id: 'crate1', type: 'crate', x: 428, y: 504, w: 56, h: 52, solid: true, color: '#5c4632' },
    { id: 'crate2', type: 'crate', x: 492, y: 512, w: 46, h: 44, solid: true, color: '#6b533c' },
    { id: 'pedestal', type: 'pedestal', x: 642, y: 486, w: 54, h: 54, solid: true, color: '#334155' },
  ];

  // Windows along the top/left edges providing subtle cool moonlight
  const WINDOWS = [
    { x: 110, y: 12, w: 96, h: 8, dir: 'down' },
    { x: 540, y: 12, w: 112, h: 8, dir: 'down' },
  ];

  // Multiple switchable light sources
  const LIGHTS = [
    { id: 'living-lamp', label: 'Living Room Lamp', x: 184, y: 162, radius: 190, color: [255, 224, 150], intensity: 0.92, isOn: true },
    { id: 'study-desk', label: 'Study Desk Lamp', x: 598, y: 94, radius: 165, color: [255, 232, 178], intensity: 0.88, isOn: true },
    { id: 'hall-sconce', label: 'Hallway Light', x: 400, y: 368, radius: 220, color: [196, 220, 255], intensity: 0.72, isOn: false },
    { id: 'kitchen-overhead', label: 'Kitchen Light', x: 200, y: 500, radius: 175, color: [255, 240, 200], intensity: 0.85, isOn: true },
    { id: 'vault-spot', label: 'Vault Spotlight', x: 669, y: 513, radius: 150, color: [148, 250, 210], intensity: 0.85, isOn: false },
  ];

  // Interactive wall switches linked to lights
  const SWITCHES = [
    { id: 'sw-living', lightId: 'living-lamp', x: 142, y: 304, label: 'Living Switch' },
    { id: 'sw-study', lightId: 'study-desk', x: 522, y: 304, label: 'Study Switch' },
    { id: 'sw-hall', lightId: 'hall-sconce', x: 256, y: 320, label: 'Hall Switch' },
    { id: 'sw-kitchen', lightId: 'kitchen-overhead', x: 142, y: 432, label: 'Kitchen Switch' },
    { id: 'sw-vault', lightId: 'vault-spot', x: 522, y: 432, label: 'Vault Switch' },
  ];

  // Interactive doors across doorways (closed doors block movement)
  const DOORS = [
    { id: 'door-study', x: 384, y: 120, w: 16, h: 72, isOpen: true, orientation: 'v', label: 'Study Door' },
    { id: 'door-living', x: 160, y: 304, w: 80, h: 16, isOpen: true, orientation: 'h', label: 'Living Door' },
    { id: 'door-office-hall', x: 540, y: 304, w: 80, h: 16, isOpen: false, orientation: 'h', label: 'Office Door' },
    { id: 'door-kitchen', x: 160, y: 416, w: 80, h: 16, isOpen: true, orientation: 'h', label: 'Kitchen Door' },
    { id: 'door-vault', x: 540, y: 416, w: 80, h: 16, isOpen: false, orientation: 'h', label: 'Vault Door' },
  ];

  // Interactive objective artifact in the Vault Room
  const ARTIFACT = {
    x: 669,
    y: 513,
    radius: 13,
    label: 'Golden Core',
  };

  global.LightSwitchLevel = {
    WORLD,
    ROOMS,
    WALLS,
    FURNITURE,
    WINDOWS,
    LIGHTS,
    SWITCHES,
    DOORS,
    ARTIFACT,
  };
})(window);
