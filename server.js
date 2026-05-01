const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const Redis = require('ioredis');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// --- UPSTASH REDIS SETUP ---
const redis = new Redis("rediss://default:gQAAAAAAAZp9AAIgcDExOWRmMDMxNTVmNzE0ZTFmYTk2ZGM3MDZhMmViNmQ1ZQ@deciding-skink-105085.upstash.io:6379"); // PASTE YOUR URL HERE

let players = {};

io.on('connection', (socket) => {
    console.log('Connection established:', socket.id);

    socket.on('joinGame', (playerName) => {
        players[socket.id] = {
            x: Math.floor(Math.random() * 700) + 50,
            y: Math.floor(Math.random() * 500) + 50,
            id: socket.id,
            name: playerName,
            score: 0,
            health: 100,
            isAlive: true,
            color: 0xff0000
        };

        socket.emit('currentPlayers', players);
        socket.broadcast.emit('newPlayer', players[socket.id]);
        broadcastLeaderboard();
    });

    socket.on('playerMovement', (movementData) => {
        if (players[socket.id] && players[socket.id].isAlive) {
            players[socket.id].x = movementData.x;
            players[socket.id].y = movementData.y;
            socket.broadcast.emit('playerMoved', players[socket.id]);
        }
    });

    // --- NEW: Broadcast bullets to other players ---
    socket.on('playerShoot', (bulletData) => {
        if (players[socket.id] && players[socket.id].isAlive) {
            // Send the bullet data to everyone EXCEPT the person who shot it
            socket.broadcast.emit('enemyFired', bulletData);
        }
    });

    socket.on('playerHit', (targetId) => {
        if (players[targetId] && players[targetId].isAlive) {
            players[targetId].health -= 25;
            players[socket.id].score += 10;

            if (players[targetId].health <= 0) {
                players[targetId].health = 0;
                players[targetId].isAlive = false;
                io.emit('playerDied', targetId);
                checkWinCondition();
            }

            io.emit('healthUpdate', { id: targetId, health: players[targetId].health });

            redis.zadd('leaderboard', players[socket.id].score, players[socket.id].name).then(() => {
                broadcastLeaderboard();
            });
        }
    });

    socket.on('requestRespawn', () => {
        if (players[socket.id]) {
            players[socket.id].health = 100;
            players[socket.id].isAlive = true;
            players[socket.id].x = Math.floor(Math.random() * 700) + 50;
            players[socket.id].y = Math.floor(Math.random() * 500) + 50;
            io.emit('playerRespawned', players[socket.id]);
        }
    });

    socket.on('disconnect', () => {
        delete players[socket.id];
        io.emit('playerDisconnected', socket.id);
        checkWinCondition();

        // --- NEW: LEADERBOARD WIPE LOGIC ---
        // If the last player leaves, delete the leaderboard from Redis
        if (Object.keys(players).length === 0) {
            redis.del('leaderboard');
            console.log('Server is empty. Leaderboard wiped for the next session.');
        }
    });
});

function checkWinCondition() {
    let alivePlayers = Object.values(players).filter(p => p.isAlive);
    let totalPlayers = Object.keys(players).length;

    if (totalPlayers > 1 && alivePlayers.length === 1) {
        let winner = alivePlayers[0];
        winner.score += 50;
        redis.zadd('leaderboard', winner.score, winner.name).then(() => broadcastLeaderboard());
        io.emit('gameOver', winner.id);
    }
}

function broadcastLeaderboard() {
    redis.zrevrange('leaderboard', 0, 4, 'WITHSCORES').then((data) => {
        let board = [];
        for (let i = 0; i < data.length; i += 2) {
            board.push({ name: data[i], score: data[i + 1] });
        }
        io.emit('updateLeaderboard', board);
    });
}

server.listen(3000, () => console.log('✅ Server alive! Bullet physics & Auto-wipe active!'));