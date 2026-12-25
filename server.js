const express = require('express');
const http = require('http');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PORT = process.env.PORT || 3000;

app.use(express.static('public'));
app.use(express.static('templates'));
app.use('/css', express.static('Clases Css'));
app.use('/js', express.static('Clases JavaScript'));

// Browser builds served straight from node_modules (see the import map in index.html)
app.use('/vendor/gsap', express.static(__dirname + '/node_modules/gsap'));
app.use('/vendor/maplibre', express.static(__dirname + '/node_modules/maplibre-gl/dist'));
app.use('/vendor/leaflet-maplibre', express.static(__dirname + '/node_modules/@maplibre/maplibre-gl-leaflet'));
app.use('/vendor/hanken', express.static(__dirname + '/node_modules/@fontsource-variable/hanken-grotesk'));

// Serve the main interface at root
app.get('/', (req, res) => {
  res.sendFile(__dirname + '/templates/index.html');
});

// Enhanced boat data simulation
class BoatDataSimulator {
  constructor() {
    // Initial position: open water in New York's Upper Bay
    this.gps = {
      latitude: 40.6680 + (Math.random() - 0.5) * 0.006,
      longitude: -74.0420 + (Math.random() - 0.5) * 0.006
    };
    
    // Navigation data
    this.navigation = {
      speed: 0, // knots
      heading: Math.random() * 360, // degrees
      course: 0, // degrees, follows the heading
      depth: 12 + Math.random() * 6, // meters
      distance: 0 // nautical miles since the server started
    };
    
    // Engine data
    this.engine = {
      rpm: 0,
      temperature: 75 + Math.random() * 15, // Celsius
      oilPressure: 30 + Math.random() * 20, // PSI
      fuelFlow: 0, // L/h
      hours: 1250 + Math.random() * 500
    };
    
    // Electrical system
    this.electrical = {
      batteryVoltage: 12.6 + Math.random() * 0.4,
      batteryLevel: 85 + Math.random() * 15, // percentage
      current: 0, // amperes
      alternatorVoltage: 0
    };
    
    this.navigation.course = this.navigation.heading;
    
    // Environmental data
    this.environment = {
      airTemperature: 20 + Math.random() * 15,
      waterTemperature: 18 + Math.random() * 8,
      humidity: 60 + Math.random() * 30,
      barometricPressure: 1013 + Math.random() * 20,
      windSpeed: Math.random() * 25, // knots
      windDirection: Math.random() * 360 // degrees
    };
    
    // Fuel system
    this.fuel = {
      level: 75 + Math.random() * 20, // percentage
      rate: 0, // L/h
      range: 0 // nautical miles
    };
    
    // System status
    this.status = {
      engineRunning: false,
      autopilot: false,
      anchor: false,
      navigation: true,
      bilgePump: false
    };
    
    this.lastUpdate = Date.now();
  }
  
  // Simulate realistic boat movement and data changes
  update() {
    const now = Date.now();
    const deltaTime = (now - this.lastUpdate) / 1000; // seconds
    this.lastUpdate = now;
    
    // Update GPS position based on speed and heading
    if (this.navigation.speed > 0) {
      const distanceNM = (this.navigation.speed * deltaTime) / 3600; // nautical miles
      const latChange = distanceNM * Math.cos(this.navigation.heading * Math.PI / 180) / 60;
      const lonChange = distanceNM * Math.sin(this.navigation.heading * Math.PI / 180) / 60;
      
      this.gps.latitude += latChange;
      this.gps.longitude += lonChange / Math.cos(this.gps.latitude * Math.PI / 180);
      this.navigation.distance += distanceNM;
      this.navigation.depth = Math.max(6, Math.min(24, this.navigation.depth + (Math.random() - 0.5) * 0.4));
      
      // The autopilot holds the set heading; without it the bow wanders a little
      if (this.status.autopilot) {
        const error = ((this.heldHeading - this.navigation.heading + 540) % 360) - 180;
        this.navigation.heading += error * Math.min(1, deltaTime * 0.5);
      } else {
        this.navigation.heading += (Math.random() - 0.5) * 0.8;
      }
      this.navigation.heading = (this.navigation.heading + 360) % 360;
      this.navigation.course = this.navigation.heading;
    }
    
    // Engine simulation
    if (this.status.engineRunning) {
      // Engine warming up/cooling down
      const targetTemp = 85 + (this.engine.rpm / 100);
      this.engine.temperature += (targetTemp - this.engine.temperature) * deltaTime * 0.1;
      
      // RPM affects other systems
      this.engine.fuelFlow = (this.engine.rpm / 1000) * 8 + Math.random() * 2;
      this.fuel.rate = this.engine.fuelFlow;
      
      // Alternator charging
      this.electrical.alternatorVoltage = 13.8 + Math.random() * 0.3;
      this.electrical.current = -5 - (this.engine.rpm / 500); // negative = charging
      
      // Battery charging when engine running
      if (this.electrical.batteryLevel < 100) {
        this.electrical.batteryLevel += deltaTime * 0.5;
      }
    } else {
      // Engine cooling down
      this.engine.temperature += (20 - this.engine.temperature) * deltaTime * 0.05;
      this.engine.fuelFlow = 0;
      this.fuel.rate = 0;
      this.electrical.alternatorVoltage = 0;
      
      // Battery drain when engine off
      this.electrical.current = 2 + Math.random(); // positive = draining
      this.electrical.batteryLevel -= deltaTime * 0.1;
    }
    
    // Update battery voltage based on level and load
    const baseVoltage = 11.8 + (this.electrical.batteryLevel / 100) * 1.2;
    this.electrical.batteryVoltage = baseVoltage - (this.electrical.current * 0.1);
    
    // Environmental changes (slow)
    this.environment.windSpeed += (Math.random() - 0.5) * 0.5;
    this.environment.windDirection += (Math.random() - 0.5) * 5;
    this.environment.airTemperature += (Math.random() - 0.5) * 0.1;
    
    // Keep values in realistic ranges
    this.navigation.speed = Math.max(0, Math.min(35, this.navigation.speed));
    this.engine.rpm = Math.max(0, Math.min(4000, this.engine.rpm));
    this.electrical.batteryLevel = Math.max(0, Math.min(100, this.electrical.batteryLevel));
    this.fuel.level = Math.max(0, Math.min(100, this.fuel.level));
    this.environment.windSpeed = Math.max(0, Math.min(50, this.environment.windSpeed));
    this.environment.windDirection = ((this.environment.windDirection % 360) + 360) % 360;
    
    // Calculate fuel range
    if (this.fuel.rate > 0) {
      this.fuel.range = (this.fuel.level / 100 * 200) / this.fuel.rate * this.navigation.speed;
    } else {
      this.fuel.range = 0;
    }
    
    return this.getAllData();
  }
  
  // Get all boat data
  getAllData() {
    return {
      timestamp: new Date().toISOString(),
      gps: this.gps,
      navigation: this.navigation,
      engine: this.engine,
      electrical: this.electrical,
      environment: this.environment,
      fuel: this.fuel,
      status: this.status
    };
  }
  
  // Control methods for testing
  setEngineState(running) {
    this.status.engineRunning = running;
    if (running) {
      this.engine.rpm = 800 + Math.random() * 200; // idle RPM
    } else {
      this.engine.rpm = 0;
      this.navigation.speed = 0;
      this.status.autopilot = false;
    }
  }
  
  setSpeed(speed) {
    if (!Number.isFinite(speed) || (speed > 0 && !this.status.engineRunning)) return;
    this.navigation.speed = Math.max(0, Math.min(35, speed));
    if (this.status.engineRunning) {
      this.engine.rpm = 800 + (this.navigation.speed / 35) * 3000; // RPM based on speed
    }
  }
  
  setHeading(heading) {
    if (!Number.isFinite(heading)) return;
    this.navigation.heading = ((heading % 360) + 360) % 360;
    this.navigation.course = this.navigation.heading;
    this.heldHeading = this.navigation.heading;
  }
  
  setAutopilot(active) {
    this.status.autopilot = Boolean(active) && this.status.engineRunning;
    this.heldHeading = this.navigation.heading;
  }
}

// Initialize boat simulator
const boatSimulator = new BoatDataSimulator();

// Socket.io connection handling
io.on('connection', (socket) => {
  console.log('Client connected');
  
  // Send initial data
  socket.emit('boatData', boatSimulator.getAllData());
  
  // Handle control commands from client; every change is echoed at once
  const echo = () => io.emit('boatData', boatSimulator.getAllData());
  socket.on('setEngine', (running) => {
    boatSimulator.setEngineState(Boolean(running));
    echo();
    console.log(`Engine ${running ? 'started' : 'stopped'}`);
  });
  
  socket.on('setSpeed', (speed) => {
    boatSimulator.setSpeed(Number(speed));
    echo();
    console.log(`Speed set to ${speed} knots`);
  });
  
  socket.on('setHeading', (heading) => {
    boatSimulator.setHeading(Number(heading));
    echo();
    console.log(`Heading set to ${heading}°`);
  });
  
  socket.on('setAutopilot', (active) => {
    boatSimulator.setAutopilot(active);
    console.log(`Autopilot ${active ? 'engaged' : 'released'}`);
    echo();
  });
  
  socket.on('disconnect', () => {
    console.log('Client disconnected');
  });
});

// Send updated boat data every second
setInterval(() => {
  const data = boatSimulator.update();
  io.emit('boatData', data);
}, 1000);

server.listen(PORT, () => {
  console.log(`⚓ SERENA Boat Interface Server running on http://localhost:${PORT}`);
  console.log(`📊 Simulating comprehensive boat data...`);
});
